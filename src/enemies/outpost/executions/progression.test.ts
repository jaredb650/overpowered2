/**
 * Executions on the real progression (build plan A8, S17): the EXECUTED style row (+150), Adrenaline tripped by `execute_`
 * kills like a kick, and a perk granted by an execution's kill (Hellfire fitted, its window one kill short) gives no hit-stop
 * while the scene holds the clock (time.ts `scaleLock`).
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../../core/contracts';
import type { KillEvent, ProgressionSystem } from '../../../core/gameplay';
import { noop } from '../../../core/stubs';
import { createProgression } from '../../../progression/index';
import type { Loadout } from '../../../progression/implants';
import { makeCtx } from '../../../sandbox/harness';

const { stand } = vi.hoisted(() => ({
  stand: (name: string) => async () => {
    const { noop: stub } = await import('../../../core/stubs');
    return { [name]: class { constructor() { return stub(name); } } };
  },
}));
vi.mock('../../../progression/callins/manager', stand('CallInManager'));
vi.mock('../../../progression/pickups/pickups', stand('Pickups'));
vi.mock('../../../progression/pickups/pods', stand('DropPods'));
vi.mock('../../../progression/frost', stand('FrostNova'));

function progression() {
  vi.stubGlobal('window', { addEventListener: () => undefined });
  const player = {
    modifiers: { speed: 1, invulnerable: false }, velocity: new THREE.Vector3(), grounded: true, eye: new THREE.Vector3(),
    position: new THREE.Vector3(), heal: () => undefined, alive: true, parked: true,
  };
  const weapons = { current: 'smg', modifiers: { shotLayers: [] as string[] }, refillMagazines: () => undefined, addAmmo: () => undefined };
  const ctx = makeCtx({
    player: player as unknown as Ctx['player'], weapons: weapons as unknown as Ctx['weapons'],
    waves: { phase: 'combat', wave: 1 } as unknown as Ctx['waves'],
    hud: noop('hud'), enemies: noop('enemies'), combat: noop('combat'), viewmodel: noop('viewmodel'), contracts: noop('contracts'),
  });
  const prog = createProgression(ctx) as ProgressionSystem & { loadout: Loadout; init(): void; reset(): void; update(): void };
  ctx.progression = prog;
  prog.init();
  prog.reset();
  const enemy = { uid: 1, id: 'trooper', score: 100, isBoss: false, center: new THREE.Vector3(), position: new THREE.Vector3(), alive: false };
  const kill = (source: string) => ctx.events.emit('enemy:killed', {
    enemy, damage: { source, type: 'melee', amount: 200 }, headshot: false, gibbed: false, sliced: false, severedCount: 0,
    playerAirborne: false, playerSliding: false, playerWallRunning: false, playerSpeed: 0, distance: 0.6, explosionId: null,
  } as unknown as KillEvent);
  const scores: { points: number; reason: string }[] = [];
  ctx.events.on('score:gain', e => scores.push({ points: e.points, reason: e.reason }));
  return { ctx, prog, kill, scores, enemy };
}

describe('executions on the real progression', () => {
  it('EXECUTED pays its +150 style row, once per execution', () => {
    const g = progression();
    g.kill('execute_pistol');
    g.ctx.events.emit('execution:kill', { enemy: g.enemy as never, kind: 'pistol', health: 10, armour: 10 });
    expect(g.scores.filter(s => s.reason === 'EXECUTED')).toEqual([{ points: 150, reason: 'EXECUTED' }]);
  });

  it('execute_ kills trip Adrenaline like kicks', () => {
    const g = progression();
    for (let i = 0; i < 3; i++) g.kill('execute_knife');
    expect(g.prog.isActive('adrenaline')).toBe(true);
  });

  it('a perk the kill grants (Hellfire, fitted) gives no hit-stop while the scene holds the clock', () => {
    for (const locked of [true, false]) {
      const g = progression();
      g.prog.loadout.fit('hellfire', true);
      const stop = vi.spyOn(g.ctx.time, 'hitStop');
      g.ctx.time.scaleLock = locked;
      for (let i = 0; i < 12; i++) g.kill('execute_pistol');
      g.ctx.time.tick(1 / 60);
      expect(g.prog.isActive('hellfire')).toBe(true);
      expect(stop).toHaveBeenCalled();
      if (locked) expect(g.ctx.time.scale).toBe(1);
      else expect(g.ctx.time.scale).toBeLessThan(1);
    }
  });
});
