import { describe, expect, it, vi } from 'vitest';
import { PlayerSense, type AiWorld } from './aiWorld';
import { melee, meleeConnect } from './attacks';
import { advance, dodge, flank } from './behaviours';
import { thinkAttacks, thinkBehaviours } from './brain';
import { Director } from './director';
import { Enemy } from './Enemy';

function encounter(count = 1) {
  const player = new PlayerSense();
  player.position.z = player.eye.z = 2;
  player.forward.z = -1;
  const ray = vi.fn(() => false);
  const hit = vi.fn();
  const alive = Array.from({ length: count }, () => {
    const e = new Enemy();
    Object.assign(e, { dist: 2, inView: true, hasLos: true, alive: true, def: { eyeHeight: 1.7 }, char: { rig: { height: 1.8 } } });
    e.center.y = 1;
    return e;
  });
  const w = {
    now: 10, player, enemies: { alive },
    ctx: { player: { takeDamage: hit }, physics: { raycastInto: ray }, world: { nav: { nearest: () => true, groundHeight: () => 0 } } },
  } as unknown as AiWorld;
  const director = new Director(w);
  Object.assign(w, { director });
  return { w, director, alive, e: alive[0]!, ray, hit };
}

describe('shared enemy decisions', () => {
  it('rechecks nearby enemies out of view without spending the entire next frame on them', () => {
    const { alive, w, director, ray } = encounter(12);
    for (const e of alive) {
      e.lod = 2;
      e.inView = false;
      e.losAt = w.now - 0.14;
    }
    const far = alive[0]!;
    far.dist = 80;
    director.updateSight(alive);
    expect(ray).toHaveBeenCalledTimes(8);
    director.beginFrame();
    director.updateSight(alive);
    expect(ray).toHaveBeenCalledTimes(11);
    expect(far.losAt).toBeLessThan(w.now);
  });

  it('chooses a ready alternative during the melee gap and respects both attack limits', () => {
    const { e, w, director, alive } = encounter(3);
    const swing = { ...melee({ name: 'swing', reach: 3, damage: 20, windup: 0.4 }), begin: vi.fn() };
    const other = { ...swing, token: 'ranged' as const, weight: 1, begin: vi.fn() };
    director.acquire(alive[1]!, 'melee');
    expect(director.meleeFree).toBe(false);
    e.attacks = alive[2]!.attacks = [swing, other];
    thinkAttacks(e, w);
    expect(e.attack).toBe(other);
    expect(e.attackPhase).toBe('windup');
    thinkAttacks(alive[2]!, w);
    expect(alive[2]!.attack).toBeNull();
    w.now += 1;
    thinkAttacks(alive[2]!, w);
    expect(alive[2]!.attack).toBe(swing);
  });

  it('requires a clear path both to start a swing and to connect after the wind-up', () => {
    const { e, w, hit, ray } = encounter();
    e.attacks = [{ ...melee({ name: 'swing', reach: 3, damage: 20, windup: 0.4 }), begin: vi.fn() }];
    e.hasLos = false;
    thinkAttacks(e, w);
    expect(e.attack).toBeNull();
    e.hasLos = true;
    thinkAttacks(e, w);
    expect(e.attackPhase).toBe('windup');
    ray.mockReturnValueOnce(true);
    expect(meleeConnect(e, w, 3, 0.1, 20, 'swing')).toBe(false);
    expect(hit).not.toHaveBeenCalled();
    expect(meleeConnect(e, w, 3, 0.1, 20, 'swing')).toBe(true);
    expect(hit).toHaveBeenCalledOnce();
  });

  it('checks cover for each player caught in the same swing', () => {
    const { e, w, ray } = encounter();
    const behindDoor = { alive: true, position: w.player.position.clone(), takeDamage: vi.fn() };
    const exposed = { alive: true, position: w.player.position.clone(), takeDamage: vi.fn() };
    exposed.position.x = 0.6;
    Object.assign(w.ctx, { coop: { world: { hostPlayers: () => [behindDoor, exposed], dodged: () => false } } });
    ray.mockReturnValueOnce(true);
    expect(meleeConnect(e, w, 3, 0.1, 20, 'swing')).toBe(true);
    expect(behindDoor.takeDamage).not.toHaveBeenCalled();
    expect(exposed.takeDamage).toHaveBeenCalledOnce();
  });

  it('finishes a one-shot manoeuvre unless a forced state interrupts it', () => {
    const { e, w } = encounter();
    let ready = true;
    const move = { name: 'move', commit: 1, score: () => ready ? 1 : 0, enter: () => { ready = false; } };
    e.behaviours = [move, advance()];
    thinkBehaviours(e, w);
    w.now += 0.5;
    thinkBehaviours(e, w);
    expect(e.behaviour).toBe(move);
    e.behaviours.push({ name: 'disabled', score: () => 5 });
    thinkBehaviours(e, w);
    expect(e.behaviour?.name).toBe('disabled');
    e.behaviours = [move];
    e.behaviour = move;
    w.now += 2;
    thinkBehaviours(e, w);
    expect(e.behaviour).toBeNull();
  });

  it('requires support for a flank, leaves a teammate in place and curves around the target', () => {
    const { alive, e, w, director } = encounter(2);
    const ally = alive[1]!;
    const pair = director.makeSquad(2, 0);
    director.joinSquad(e, pair, 0);
    director.joinSquad(ally, pair, 1);
    e.position.z = -15;
    e.dist = 17;
    const circle = flank(17);
    ally.alive = false;
    expect(circle.score(e, w)).toBe(0);
    ally.alive = true;
    e.behaviours = [circle, advance()];
    thinkBehaviours(e, w);
    expect(e.behaviour).toBe(circle);
    expect(circle.score(ally, w)).toBe(0);
    expect(e.moveTarget.z).toBeLessThan(-8);
    const last = e.moveTarget.clone();
    e.hasLos = false;
    w.player.position.x = 12;
    thinkBehaviours(e, w);
    expect(e.moveTarget).toEqual(last);
  });

  it('checks both sides and cancels a boxed-in dodge without applying an impulse', () => {
    const { e, w, ray } = encounter();
    ray.mockReturnValue(true);
    e.aimedAt = 1;
    e.behaviours = [advance(), dodge(12, 2)];
    thinkBehaviours(e, w);
    expect(ray).toHaveBeenCalledTimes(2);
    expect(e.push.length()).toBe(0);
    thinkBehaviours(e, w);
    expect(e.behaviour?.name).toBe('advance');
  });
});
