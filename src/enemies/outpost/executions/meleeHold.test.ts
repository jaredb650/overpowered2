/**
 * The melee key through the real weapon system (weapons/Weapons.ts, build plan A1): with no execution target the kick starts
 * on the press, the same frame as always; with one, a tap kicks on the release, a half hold does nothing, and a full hold
 * begins the execution and never kicks.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { KickMove } from '../../../core/gameplay';
import { makeRange, type Range } from '../../../weapons/testkit';

let r: Range;
beforeAll(async () => {
  r = await makeRange();
});

function setup(offer: boolean) {
  r.reset();
  r.player.position.set(0, 0, 0);
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, 0, -1);
  r.player.grounded = true;
  r.weapons.give('smg');
  r.weapons.switchTo('smg');
  r.run(0.5);
  const kicks: KickMove[] = [];
  r.ctx.viewmodel.kick = vi.fn((move: KickMove) => { kicks.push(move); });
  const begin = vi.fn();
  r.weapons.meleeHold = { offer: () => offer, begin };
  const ring = vi.fn();
  (r.ctx.hud as { hold?: unknown }).hold = ring;
  return { kicks, begin, ring };
}

/** Holds the melee key for `seconds` (whole frames of 1/60), then lets go and runs one more frame. */
function hold(seconds: number): void {
  r.input.simulate('melee', true);
  const frames = Math.max(1, Math.round(seconds * 60));
  for (let i = 0; i < frames; i++) r.run(1 / 60);
  r.input.simulate('melee', false);
  r.run(1 / 60);
}

describe('F near an execution target (A1)', () => {
  it('no target: the kick starts on the press, the same frame', () => {
    const t = setup(false);
    r.input.simulate('melee', true);
    r.run(1 / 60);
    expect(t.kicks).toEqual(['kick']);
    r.input.simulate('melee', false);
    r.weapons.meleeHold = null;
  });
  it('a tap under 0.2 s kicks, on the release', () => {
    const t = setup(true);
    r.input.simulate('melee', true);
    r.run(1 / 60);
    expect(t.kicks).toEqual([]);
    for (let i = 0; i < 5; i++) r.run(1 / 60);
    r.input.simulate('melee', false);
    r.run(1 / 60);
    expect(t.kicks).toEqual(['kick']);
    expect(t.begin).not.toHaveBeenCalled();
    r.weapons.meleeHold = null;
  });
  it('released between 0.2 and 0.45 s: nothing at all', () => {
    const t = setup(true);
    hold(0.3);
    expect(t.kicks).toEqual([]);
    expect(t.begin).not.toHaveBeenCalled();
    // The ring showed once past 0.12 s, and never at the start.
    expect(t.ring).toHaveBeenCalled();
    for (const [fill] of t.ring.mock.calls as [number][]) expect(fill).toBeGreaterThan(0);
    r.weapons.meleeHold = null;
  });
  it('held to 0.45 s: the execution begins, once, and no kick', () => {
    const t = setup(true);
    hold(0.5);
    expect(t.begin).toHaveBeenCalledTimes(1);
    expect(t.kicks).toEqual([]);
    r.weapons.meleeHold = null;
  });
});
