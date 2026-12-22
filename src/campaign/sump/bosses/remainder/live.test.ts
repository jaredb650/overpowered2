import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../../../core/contracts';
import type { SumpSfx } from '../../sfx';
import { RemainderBossController } from './controller';
import { KettleFight } from './live';

function arena() {
  const scene = new THREE.Scene();
  const player = {
    alive: true, dashing: false, grounded: true, position: new THREE.Vector3(18, 0, 4),
    takeDamage: vi.fn(), push: vi.fn(),
  };
  const ctx = {
    render: { scene, lights: { flash: vi.fn() }, post: { flash: vi.fn() } },
    player, camera: { addTrauma: vi.fn() }, world: { nav: { groundHeight: () => 0 } },
    fx: { ring: vi.fn(), sparks: vi.fn(), smoke: vi.fn(), flame: vi.fn(), tracer: vi.fn() },
    progression: { pickups: [], placePickup: vi.fn() },
  } as unknown as Ctx;
  const fight = new KettleFight(ctx, { remainderArmSlam: vi.fn(), boreAirstrikeImpact: vi.fn() } as unknown as SumpSfx);
  const boss = new RemainderBossController({ callbacks: fight.callbacks });
  boss.wake();
  return { scene, player, fight, boss, ctx };
}

describe('Remainder attack consequences', () => {
  it('locks a telegraph to the floor, gives the player room to escape and respects a dash on impact', () => {
    const { scene, player, fight } = arena();
    const p = player.position.clone().setY(3);
    fight.callbacks.onMove!({ move: 'arm_slam', target: p });
    expect(scene.children[0]!.position.y).toBeCloseTo(0.09);
    player.position.x += 6;
    fight.callbacks.onArmSlamImpact!('L', p, 0.7);
    expect(player.takeDamage).not.toHaveBeenCalled();
    player.position.x -= 6;
    player.dashing = true;
    fight.callbacks.onArmSlamImpact!('L', p, 0.7);
    expect(player.takeDamage).not.toHaveBeenCalled();
    player.dashing = false;
    fight.callbacks.onArmSlamImpact!('L', p, 0.7);
    expect(player.takeDamage).toHaveBeenCalledWith(expect.objectContaining({ amount: 34, source: 'remainder' }));
    fight.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('warns before a vent, leaves the target behind and removes pending eruptions on reset', () => {
    const { scene, player, fight, boss } = arena();
    fight.update(7, boss);
    expect(scene.children).toHaveLength(1);
    player.position.z += 9;
    fight.update(1.6, boss);
    expect(player.takeDamage).not.toHaveBeenCalled();
    expect(scene.children).toHaveLength(0);
    fight.update(5, boss);
    fight.update(1.6, boss);
    expect(player.takeDamage).toHaveBeenCalledTimes(1);
    fight.update(6, boss);
    fight.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('continues the LEDGER strikes until the exposed core collapses, even if the player is out of ammunition', () => {
    const { scene, player, fight, boss, ctx } = arena();
    const advance = (seconds: number) => {
      for (let i = 0; i < seconds * 30; i++) {
        boss.update(1 / 30);
        fight.update(1 / 30, boss);
      }
    };
    advance(4.5);
    for (const index of [0, 1, 2] as const) {
      boss.openIntake(index);
      advance(1.2);
      boss.damageIntake(index, 5000);
      advance(2);
    }
    advance(3);
    for (const side of ['L', 'R'] as const) boss.damageArmSegment(side, 4, 1500);
    advance(3.5);
    expect(boss.getPhase()).toBe('open_lid');
    boss.damageLidBrake(0, 5000);
    boss.damageLidBrake(1, 5000);
    player.position.set(0, 12, 30);
    advance(26);
    expect(boss.getHudState().airstrikesLanded).toBe(3);
    expect(boss.getPhase()).toBe('dead');
    expect(ctx.progression.placePickup).toHaveBeenCalled();
    expect(scene.children).toHaveLength(0);
    fight.dispose();
  });
});
