/**
 * A man given his death blow and only waiting to fall (`Enemy.doomed`: the katana disarm's man bleeding out on his knees
 * past the player's release) does not hold a wave open, nor count on the HUD's "left", while a living man does.
 */
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { EnemyManager } from './EnemyManager';
import { standing, Waves } from './waves';

const standingOf = (alive: { doomed: boolean }[]): number => {
  const n = Object.getOwnPropertyDescriptor(EnemyManager.prototype, 'standing')!.get!.call({ alive }) as number;
  expect(n).toBe(standing(alive));
  return n;
};

function clearing(alive: { doomed: boolean }[]): string {
  const manager = { alive, bossDying: false, queued: 0 };
  const ctx = {
    time: { dt: 0.1 }, enemies: manager, audio: { music() {}, play() {} }, world: { objects: { setReactorState() {} } },
    events: { emit() {} }, hud: { feed() {} },
  };
  const w = new Waves();
  w.init(ctx as unknown as Ctx);
  const x = w as unknown as { phase: string; queue: unknown[]; queueCursor: number; bossIds: unknown[]; checkClear(): void };
  x.phase = 'clearing';
  x.queue = [];
  x.queueCursor = 0;
  x.bossIds = [];
  x.checkClear();
  return x.phase;
}

describe('a doomed man (alive, only waiting to fall)', () => {
  it('is not standing: the wave clears without waiting on him, and a living man still holds it', () => {
    expect(standingOf([{ doomed: true }])).toBe(0);
    expect(standingOf([{ doomed: true }, { doomed: false }])).toBe(1);
    expect(clearing([{ doomed: true }])).toBe('intermission');
    expect(clearing([{ doomed: false }])).toBe('clearing');
    expect(clearing([{ doomed: true }, { doomed: false }])).toBe('clearing');
  });
});
