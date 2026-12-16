import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { Ctx } from '../core/contracts';
import type { Enemy } from './Enemy';
import { threatensPlayer, underThreat } from './bulletThreat';
import { Soldier, enlist } from './outpost/soldier';

function fixture() {
  const enemy = { alive: true, position: new Vector3(35, 0, 0), hasLos: true } as Enemy;
  const player = { position: new Vector3() };
  const ctx = { time: { elapsed: 5 }, player, enemies: { alive: [enemy] } } as unknown as Ctx;
  const soldier = new Soldier();
  enlist(enemy, soldier);
  return { ctx, enemy, soldier };
}

describe('local Bullet Cam threats', () => {
  it('distinguishes hearing the gun from actually spotting the player', () => {
    const { ctx, enemy, soldier } = fixture();
    soldier.knownAt = 5;
    soldier.alertUntil = 9;
    expect(underThreat(ctx)).toBe(false);
    soldier.sees = true;
    expect(underThreat(ctx)).toBe(true);
    expect(underThreat(ctx, enemy)).toBe(false);
  });

  it('counts nearby enemies even behind cover, but ignores surrendered soldiers', () => {
    const { ctx, enemy, soldier } = fixture();
    enemy.position.x = 12;
    enemy.hasLos = false;
    expect(threatensPlayer(ctx, enemy)).toBe(true);
    soldier.fate = 'surrender';
    expect(threatensPlayer(ctx, enemy)).toBe(false);
  });

  it.each(['playerSeenAt', 'firedAt'] as const)('remembers contact briefly after %s', key => {
    const { ctx, soldier } = fixture();
    soldier[key] = 4;
    expect(underThreat(ctx)).toBe(true);
    ctx.time.elapsed = 6;
    expect(underThreat(ctx)).toBe(false);
  });

  it('covers a distant attacking enemy but ignores one aiming at a decoy', () => {
    const { ctx, enemy } = fixture();
    enemy.attackPhase = 'windup';
    expect(underThreat(ctx)).toBe(true);
    enemy.quarry = {} as typeof ctx.player;
    expect(underThreat(ctx)).toBe(false);
  });
});
