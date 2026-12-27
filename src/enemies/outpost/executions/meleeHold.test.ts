/**
 * The melee key through the real weapon system (weapons/Weapons.ts, build plan A1): with no execution target the kick starts
 * on the press, the same frame as always; with one, a tap kicks on the release, a half hold does nothing, and a full hold
 * begins the execution and never kicks.
 */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { KickMove } from '../../../core/gameplay';
import type { AiWorld } from '../../aiWorld';
import { CUFF_HOLD } from '../capture';
import type { Outpost } from '../index';
import { Soldier } from '../soldier';
import { Executions } from './index';
import { placeholder } from './placeholder';
import { EXEC_IDS } from './scene';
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

describe('F near an execution target (Unified Tap-F)', () => {
  it('no target: the kick starts on the press, the same frame', () => {
    const t = setup(false);
    r.input.simulate('melee', true);
    r.run(1 / 60);
    expect(t.kicks).toEqual(['kick']);
    r.input.simulate('melee', false);
    r.weapons.meleeHold = null;
  });
  it('if meleeHold.begin() returns false on press, Weapons falls through to normal kick instead of consuming F', () => {
    const t = setup(true);
    r.weapons.meleeHold = { offer: () => true, begin: () => false };
    r.input.simulate('melee', true);
    r.run(1 / 60);
    r.input.simulate('melee', false);
    expect(t.kicks).toEqual(['kick']);
    r.weapons.meleeHold = null;
  });

  it('looking at a prompted target: tapping F immediately starts the execution on press with no hold ring and no kick', () => {
    const t = setup(true);
    r.input.simulate('melee', true);
    r.run(1 / 60);
    expect(t.begin).toHaveBeenCalledTimes(1);
    expect(t.kicks).toEqual([]);
    expect(t.ring).not.toHaveBeenCalled();
    r.input.simulate('melee', false);
    r.run(1 / 60);
    expect(t.begin).toHaveBeenCalledTimes(1);
    expect(t.kicks).toEqual([]);
    r.weapons.meleeHold = null;
  });
  it('holding F on a target still begins immediately once on press and never triggers a kick', () => {
    const t = setup(true);
    hold(0.5);
    expect(t.begin).toHaveBeenCalledTimes(1);
    expect(t.kicks).toEqual([]);
    expect(t.ring).not.toHaveBeenCalled();
    r.weapons.meleeHold = null;
  });
  it('a grounded Elite takes a held key, as long as the cuffs take; let go early it is a kick', () => {
    const t = setup(true);
    r.weapons.meleeHold = { offer: () => true, begin: t.begin, slow: () => true };
    hold(CUFF_HOLD - 0.1);
    expect(t.begin).not.toHaveBeenCalled();
    expect(t.kicks).toEqual(['kick']);
    r.run(2);
    t.kicks.length = 0;
    hold(CUFF_HOLD + 0.1);
    expect(t.begin).toHaveBeenCalledTimes(1);
    expect(t.kicks).toEqual([]);
    expect(t.ring).toHaveBeenLastCalledWith(1);
    r.weapons.meleeHold = null;
  });
});

/**
 * The real gate (Executions) behind the real weapon system, with a mortally wounded man 2 m ahead: alone he is offered and
 * tapping F immediately begins the finisher; in co-op or PvP nothing is looked for, nothing shows, and F kicks on the press (A10).
 */
describe('F with the real executions gate (A10)', () => {
  function gate(mode: 'solo' | 'coop' | 'pvp') {
    r.reset();
    r.player.position.set(0, 0, 0);
    r.player.eye.set(0, 1.6, 0);
    r.player.forward.set(0, 0, -1);
    r.player.grounded = true;
    Object.assign(r.player, { state: 'ground', parked: false });
    r.weapons.give('smg');
    r.weapons.switchTo('smg');
    r.run(0.5);
    const kicks: KickMove[] = [];
    r.ctx.viewmodel.kick = vi.fn((move: KickMove) => { kicks.push(move); });
    (r.ctx.viewmodel as { execHands?: unknown }).execHands = {};
    const hud = { hitMarker() {}, feed() {}, follow: vi.fn(() => () => {}), hold: vi.fn() };
    r.ctx.hud = hud as unknown as typeof r.ctx.hud;
    (r.ctx as { coop?: unknown }).coop = mode === 'coop' ? { world: {} } : undefined;
    (r.ctx as { pvp?: unknown }).pvp = mode === 'pvp' ? { active: true } : undefined;
    // A mortally wounded Trooper 2 m ahead, on his feet, facing the player.
    const e = {
      uid: 77, id: 'trooper', alive: true, isBoss: false, machine: false, scriptedNpc: false, pinned: false, carried: false, burning: 0,
      nonHostile: false, attack: null, position: new THREE.Vector3(0, 0, -2), center: new THREE.Vector3(0, 1.2, -2), yaw: 0,
      def: { chest: 1.2 }, maim: { legs: 2, arms: 2 }, char: { severed: new Set(), anim: { prone: false } },
    };
    const s = new Soldier();
    s.e = e as unknown as Soldier['e'];
    s.injuries.condition = 'mortal';
    const o = { soldiers: [s], comms: { silence() {}, say() {} }, killOutright: vi.fn(), dropWeapon: vi.fn() };
    const x = new Executions({ ctx: r.ctx, now: 0 } as unknown as AiWorld, o as unknown as Outpost);
    x.init();
    // The stage A placeholders, whatever the scene files hold now (the gate is the core's, not a scene's).
    x.scenes = EXEC_IDS.map(id => placeholder(id));
    const begin = vi.fn();
    x.hold.begin = begin;
    const frame = () => {
      (x as unknown as { w: { now: number } }).w.now = r.ctx.time.elapsed;
      x.update();
      r.run(1 / 60);
    };
    for (let i = 0; i < 12; i++) frame();
    return { x, kicks, hud, begin, frame };
  }

  afterEach(() => {
    (r.ctx as { coop?: unknown }).coop = undefined;
    (r.ctx as { pvp?: unknown }).pvp = undefined;
    r.weapons.meleeHold = null;
  });

  it('alone: he is offered, the [F] Execute prompt shows, and tapping F immediately begins the execution with no kick', () => {
    const g = gate('solo');
    expect(g.x.focused).not.toBeNull();
    expect(g.hud.follow).toHaveBeenCalled();
    r.input.simulate('melee', true);
    g.frame();
    r.input.simulate('melee', false);
    g.frame();
    expect(g.begin).toHaveBeenCalledTimes(1);
    expect(g.kicks).toEqual([]);
    expect(g.hud.hold).not.toHaveBeenCalled();
  });

  for (const mode of ['coop', 'pvp'] as const) {
    it(`${mode}: nothing looked for, no prompt, no ring, and F kicks on the press`, () => {
      const g = gate(mode);
      expect(g.x.focused).toBeNull();
      r.input.simulate('melee', true);
      g.frame();
      expect(g.kicks).toEqual(['kick']);
      for (let i = 0; i < 30; i++) g.frame();
      r.input.simulate('melee', false);
      g.frame();
      expect(g.begin).not.toHaveBeenCalled();
      expect(g.hud.follow).not.toHaveBeenCalled();
      expect(g.hud.hold).not.toHaveBeenCalled();
    });
  }

  it('a grenade press while locked in an execution: no grenade, and the weapon takes no input', () => {
    const g = gate('solo');
    let locked = false;
    g.x.hold.locked = () => locked;
    g.begin.mockImplementation(() => { locked = true; });
    const before = r.weapons.grenades;
    r.input.simulate('melee', true);
    g.frame();
    r.input.simulate('melee', false);
    r.input.simulate('grenade', true);
    for (let i = 0; i < 10; i++) g.frame();
    r.input.simulate('grenade', false);
    g.frame();
    expect(r.weapons.grenades).toBe(before);
  });
});

/** A scene running (`meleeHold.locked`): the weapon takes no input at all; at release it is the weapon it always was. */
describe('weapon input during a scene and at its release (A15, decision 2026-12-04)', () => {
  let locked = true;
  function scene(weapon: 'satchel' | 'smg') {
    r.reset();
    r.player.position.set(0, 0, 0);
    r.player.eye.set(0, 1.6, 0);
    r.player.forward.set(0, 0, -1);
    r.player.grounded = true;
    r.weapons.give(weapon);
    r.weapons.switchTo(weapon);
    r.run(1.2);
    const kicks: KickMove[] = [];
    r.ctx.viewmodel.kick = vi.fn((move: KickMove) => { kicks.push(move); });
    locked = true;
    r.weapons.meleeHold = { offer: () => false, begin: vi.fn(), locked: () => locked };
    return { kicks };
  }

  afterEach(() => {
    r.weapons.meleeHold = null;
  });

  it('a planted charge is not set off by RMB while a scene runs, and is after it', () => {
    scene('satchel');
    const stickies = vi.spyOn(r.combat.projectiles, 'stickyCount').mockReturnValue(1);
    const detonate = vi.spyOn(r.weapons as unknown as { detonateStickies(id: string): void }, 'detonateStickies').mockImplementation(() => {});
    r.input.simulate('aim', true);
    r.run(1 / 60);
    r.input.simulate('aim', false);
    r.run(1 / 60);
    expect(detonate).not.toHaveBeenCalled();
    locked = false;
    r.input.simulate('aim', true);
    r.run(1 / 60);
    r.input.simulate('aim', false);
    expect(detonate).toHaveBeenCalledTimes(1);
    stickies.mockRestore();
    detonate.mockRestore();
  });

  it('no aiming down the sights while a scene runs', () => {
    scene('smg');
    r.input.simulate('aim', true);
    r.run(0.4);
    expect(r.weapons.aim ?? 0).toBe(0);
    // Free again: a fresh press aims as always.
    locked = false;
    r.input.simulate('aim', false);
    r.run(1 / 60);
    r.input.simulate('aim', true);
    r.run(0.4);
    expect(r.weapons.aim ?? 0).toBeGreaterThan(0.5);
    r.input.simulate('aim', false);
  });

  it('at release (the damage grace still running) F kicks on the press and the gun fires', () => {
    const t = scene('smg');
    r.input.simulate('melee', true);
    r.run(1 / 60);
    r.input.simulate('melee', false);
    expect(t.kicks).toEqual([]);
    locked = false;
    r.run(0.6);
    r.input.simulate('melee', true);
    r.run(1 / 60);
    r.input.simulate('melee', false);
    expect(t.kicks).toEqual(['kick']);
    r.run(0.8);
    const mag = r.weapons.ammo().mag;
    r.input.simulate('fire', true);
    r.run(0.2);
    r.input.simulate('fire', false);
    expect(r.weapons.ammo().mag).toBeLessThan(mag);
  });
});
