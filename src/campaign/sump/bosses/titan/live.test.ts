import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { humanoidRig } from '../../../../characters/rig';
import type { Ctx, DamageInfo } from '../../../../core/contracts';
import { Enemy } from '../../../../enemies/Enemy';
import { PlayerSense, type AiWorld } from '../../../../enemies/aiWorld';
import { ENEMIES } from '../../../../enemies/data';
import { TestDummy } from '../../../../gore/testDummy';
import { DamagedTitanController } from '../../enemies/variants';
import { mountPressTitan } from './live';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function press(distance: number, hp = 5400) {
  const enemy = new Enemy();
  enemy.id = 'damaged_titan';
  enemy.def = ENEMIES.damaged_titan;
  enemy.maxHealth = 5400;
  enemy.health = hp;
  enemy.alive = enemy.hasLos = true;
  enemy.char = new TestDummy(humanoidRig('titan', { scale: 3.8, bulk: 1.4, reach: 1.18 }));
  const player = new PlayerSense();
  player.position.z = distance;
  const takeDamage = vi.fn(), launch = vi.fn(), stop = vi.fn(), gib = vi.fn(), onSignal = vi.fn();
  const raycast = vi.fn((): unknown => null);
  const ctx = {
    characters: {}, player: { position: player.position, takeDamage, launch },
    world: { nav: { groundHeight: () => 0, linkAhead: () => null, flowDirection: () => false, nearest: () => false } },
    physics: { radialImpulse: vi.fn(), raycast }, time: { playerDt: 1 / 60 },
    fx: { smoke: vi.fn(), sparks: vi.fn(), ring: vi.fn(), explosion: vi.fn() },
    render: { lights: { flash: vi.fn() }, decals: { add: vi.fn() } },
    camera: { addTrauma: vi.fn() }, audio: { play: vi.fn(), startLoop: () => ({ stop }) },
    gore: { gib },
  } as unknown as Ctx;
  const telegraphs = {
    zone: vi.fn(), lane: vi.fn(() => 1), releaseLane: vi.fn(), acquireLaser: vi.fn(() => 2),
    releaseLaser: vi.fn(), glint: vi.fn(), setLaserStrength: vi.fn(), aimLaser: vi.fn(),
  };
  const w = { player, ctx, telegraphs, director: { clearLine: () => true }, enemies: { alive: [enemy] }, now: 1 } as unknown as AiWorld;
  const controller = new DamagedTitanController({ onSignal });
  const mount = mountPressTitan(ctx, enemy, controller);
  const boss = enemy.boss!;
  const step = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      boss.drive!(enemy, w, 1 / 60);
      mount.update(1 / 60);
    }
  };
  const land = () => {
    enemy.position.y = enemy.char.root.position.y = 0;
    enemy.center.y = 4.8;
    enemy.entrance = 'none';
    enemy.airborne = false;
    boss.onLand!(enemy, w);
  };
  return { enemy, player, controller, mount, w, boss, land, step, takeDamage, launch, telegraphs, stop, raycast, gib, onSignal };
}

describe('Press Hall Damaged Titan', () => {
  it('uses the actual landing, shocks once and makes the missing cannon misfire before combat', () => {
    const h = press(6);
    expect(h.enemy.char.severed.has('forearmR')).toBe(true);
    h.mount.update(3);
    expect(h.controller.state).toBe('dropping');
    h.land();
    h.step(0.1);
    expect(h.takeDamage).not.toHaveBeenCalled();
    h.step(2);
    expect(h.controller.state).toBe('stump_tell');
    expect(h.launch).toHaveBeenCalledOnce();
    expect(h.takeDamage).toHaveBeenCalledOnce();
    h.step(1.3);
    expect(h.controller.activeAttack).toBe('forge_hammer_sweep');
    h.mount.dispose();
  });

  it('projects a front hit onto the animated chest and opens the weak point during venting', () => {
    const h = press(18);
    h.land();
    const core = h.enemy.char.root.getObjectByName('Press crucible')!;
    h.enemy.char.root.rotation.y = 0.86;
    const dir = core.getWorldDirection(v()).negate();
    const hit = { point: core.getWorldPosition(v()).addScaledVector(dir, 0.28), dir } as DamageInfo;
    const damage = (n = 50) => h.boss.filter(h.enemy, h.w, n, hit, 'chest');
    expect(damage()).toBe(100);
    h.step(2);
    expect(damage()).toBe(175);
    expect(damage(9999)).toBe(270);
    dir.negate();
    expect(damage()).toBe(39);
    dir.negate();
    hit.point.x += 1.5;
    expect(damage()).toBe(39);
    h.mount.dispose();
    expect(core.parent).toBeNull();
  });

  it('commits to the warned hammer arc and chains a jumpable stomp at low HP', () => {
    const h = press(5, 2000);
    h.land();
    h.step(3.5);
    h.takeDamage.mockClear();
    expect(h.telegraphs.lane).toHaveBeenCalledOnce();
    h.step(1);
    expect(h.takeDamage).toHaveBeenCalledWith(expect.objectContaining({ type: 'melee', amount: 28 }));
    h.step(1.1);
    expect(h.controller.activeAttack).toBe('stomp');
    h.player.grounded = false;
    h.step(1);
    expect(h.takeDamage).toHaveBeenCalledOnce();
    h.mount.dispose();
  });

  it('lets the player get behind the swing and disarm the hammer', () => {
    const h = press(5);
    h.land();
    h.step(3.5);
    h.takeDamage.mockClear();
    h.player.position.z = -5;
    h.step(1.1);
    expect(h.takeDamage).not.toHaveBeenCalled();
    h.enemy.maim.offArm = false;
    h.step(5);
    expect(h.telegraphs.lane).toHaveBeenCalledOnce();
    expect(h.telegraphs.acquireLaser).toHaveBeenCalled();
    h.mount.dispose();
  });

  it.each(['exposed', 'jump', 'cover', 'return'] as const)('tests the visible thermal sweep against the player and walls (%s)', mode => {
    const h = press(21, mode === 'return' ? 2600 : 5400);
    h.land();
    h.step(4.5);
    expect(h.telegraphs.acquireLaser).toHaveBeenCalledOnce();
    expect(h.takeDamage).not.toHaveBeenCalled();
    if (mode === 'cover') h.raycast.mockReturnValue({ point: v(0, 3, 10), normal: v(0, 0, -1) });
    if (mode === 'jump') h.player.position.y = 1.8;
    h.step(3);
    const hits = h.takeDamage.mock.calls.length;
    if (mode === 'return') expect(hits).toBeGreaterThanOrEqual(2);
    else if (mode === 'exposed') expect(hits).toBeGreaterThan(0);
    else expect(hits).toBe(0);
    expect(h.stop).toHaveBeenCalledOnce();
    expect(h.telegraphs.releaseLaser).toHaveBeenCalledOnce();
    h.mount.dispose();
  });

  it('cuts the beam on death, hands the remains to gore once and leaves mission signals to the director', () => {
    const h = press(22);
    h.land();
    h.step(5);
    h.enemy.alive = false;
    h.enemy.health = 0;
    h.boss.onDeath(h.enemy, h.w, {} as DamageInfo);
    expect(h.controller.state).toBe('dead');
    expect(h.onSignal).not.toHaveBeenCalled();
    expect(h.stop).toHaveBeenCalledOnce();
    h.boss.dying(h.enemy, h.w, 1.3);
    h.boss.finish(h.enemy, h.w);
    h.mount.dispose();
    expect(h.gib).toHaveBeenCalledOnce();
    expect(h.telegraphs.releaseLaser).toHaveBeenCalledOnce();
    expect(h.enemy.char.root.getObjectByName('Press crucible')).toBeUndefined();
  });
});
