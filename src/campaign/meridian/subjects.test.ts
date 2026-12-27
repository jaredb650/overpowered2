import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, GameEvents } from '../../core/contracts';
import { EventBus } from '../../core/events';
import type { Enemy } from '../../enemies/Enemy';
import { enlist, Soldier, soldierOf } from '../../enemies/outpost/soldier';
import { Subjects } from './subjects';

function yard() {
  let uid = 0;
  const spawn = (_id: string, position: Vector3) => {
    const e = { uid: ++uid, position, alive: true, char: { anim: {} }, plates: [] } as unknown as Enemy;
    const s = new Soldier();
    s.e = e;
    s.squad = { outpost: { w: { now: 20 } } } as unknown as Soldier['squad'];
    enlist(e, s);
    return e;
  };
  const outpost = {
    collapse(s: Soldier) { s.fate = 'surrender'; },
    onSurrender(s: Soldier) { s.surrendered = true; },
    muster: () => ({}),
    enlistInto: (_squad: object, id: string, at: Vector3) => spawn(id, at),
  };
  const events = new EventBus<GameEvents>();
  const replace = vi.fn();
  const withdraw = vi.fn((e: Enemy) => { e.alive = false; });
  const actors = new Subjects({
    player: { position: new Vector3() }, events, enemies: { spawn, outpost, withdraw }, time: { elapsed: 20 },
  } as unknown as Ctx, replace);
  const captive = () => soldierOf(actors.target!)!;
  return { actors, captive, events, replace, withdraw };
}

describe('Meridian custody', () => {
  it('keeps the last soldier through all three states, with no morale roll', () => {
    const { actors, captive } = yard();
    actors.enter('surrender');
    expect(actors.tick(.1)).toBe(false);
    actors.target!.alive = false;
    expect(actors.tick(.1)).toBe(true);
    const last = captive();
    actors.enter('question');
    expect(captive()).toBe(last);
    expect(actors.tick(.1)).toBe(false);
    last.questioned = true;
    expect(actors.tick(.1)).toBe(true);
    actors.enter('release');
    expect(captive()).toBe(last);
    expect(actors.tick(3)).toBe(false);
    expect(captive()).toBe(last);
  });

  it('does not wait for a downed soldier to bleed out before the other surrenders', () => {
    const { actors, captive } = yard();
    actors.enter('surrender');
    const first = captive();
    first.downed = true;
    expect(actors.tick(.1)).toBe(true);
    expect(captive()).not.toBe(first);
    expect(captive().surrendered).toBe(true);
  });

  it('can continue after both members of the opening pair die together', () => {
    const { actors, captive } = yard();
    actors.enter('surrender');
    actors.target!.alive = false;
    actors.target!.alive = false;
    expect(actors.tick(1.2)).toBe(false);
    expect(actors.tick(.05)).toBe(true);
    actors.enter('question');
    expect(captive().surrendered).toBe(true);
  });

  it('replaces an interrupted extraction but gives the active drone time to finish', () => {
    const { actors, captive } = yard();
    actors.enter('capture');
    const previous = captive();
    previous.cuffed = true;
    expect(actors.tick(20)).toBe(false);
    expect(captive()).toBe(previous);
    expect(actors.tick(6)).toBe(false);
    expect(captive()).not.toBe(previous);
    expect(captive().surrendered).toBe(true);
  });

  for (const id of ['question', 'release', 'capture', 'execution'] as const) {
    it('restores a usable ' + id + ' after repeated deaths, removal, injury and pool reuse', () => {
      const { actors, captive, replace, withdraw } = yard();
      actors.enter(id);
      for (const loss of ['kill', 'release', 'down', 'fall', 'reuse']) {
        const old = actors.target!;
        if (loss === 'kill') old.alive = false;
        if (loss === 'release') captive().released = true;
        if (loss === 'down') captive().downed = true;
        if (loss === 'fall') old.position.x += 90;
        if (loss === 'reuse') old.uid += 900;
        expect(actors.tick(.6)).toBe(false);
        expect(actors.tick(.6)).toBe(false);
        expect(actors.target).not.toBe(old);
        expect(captive().surrendered).toBe(true);
        expect(captive().questioned).toBe(id === 'release');
        expect(captive().cuffed).toBe(false);
        if (loss === 'reuse') expect(withdraw).not.toHaveBeenCalledWith(old);
      }
      expect(replace).toHaveBeenCalledTimes(5);
    });
  }

  it('survives premature cuffs and rejects the old extraction when the next prisoner is in place', () => {
    const { actors, captive, events } = yard();
    actors.enter('question');
    const old = actors.target!;
    captive().cuffed = true;
    expect(actors.tick(2)).toBe(false);
    expect(actors.target).not.toBe(old);
    actors.enter('capture');
    const current = actors.target!;
    captive().cuffed = true;
    events.emit('prisoner:secured', { enemy: old, bounty: 100 });
    expect(actors.tick(8)).toBe(false);
    expect(actors.target).toBe(current);
    events.emit('prisoner:secured', { enemy: current, bounty: 100 });
    current.alive = false;
    expect(actors.tick(.1)).toBe(true);
  });
});
