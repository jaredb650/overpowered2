import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx, DamageInfo } from '../core/contracts';
import { countsAsHeadshot, type KillEvent } from '../core/gameplay';
import { EXEC_IDS } from '../enemies/outpost/executions/scene';
import { KICK_SOURCE_OF } from '../weapons/melee/kickData';
import { ScoreKeeper } from './score';
import { skillshot } from './skillshots';

function kill(source: string, damage: Partial<DamageInfo> = {}, event: Partial<KillEvent> = {}): KillEvent {
  return {
    enemy: { score: 100, frozen: 0, uid: 1 }, damage: { type: 'bullet', source, ...damage },
    headshot: false, distance: 10, ...event,
  } as KillEvent;
}

function score() {
  const feed = vi.fn(), floatText = vi.fn(), emit = vi.fn();
  const ctx = {
    events: { emit }, audio: { play: vi.fn() }, hud: { feed, floatText },
    player: { velocity: { x: 0, z: 0 }, parked: false, health: 100 },
    time: { frame: 0 }, waves: { wave: 1 },
  };
  return { k: new ScoreKeeper(ctx as unknown as Ctx), feed, floatText, emit };
}

describe('skillshot scoring', () => {
  beforeEach(() => { vi.stubGlobal('window', { addEventListener: vi.fn() }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('gives every kick source and execution its own name and positive bonus', () => {
    const names = new Set<string>();
    for (const source of new Set([...Object.values(KICK_SOURCE_OF).filter(Boolean), 'wallSplat', 'bodyBowl',
      ...[...EXEC_IDS, 'backBreaker', 'deadWeight'].map(id => 'execute_' + id)])) {
      const move = skillshot(kill(source, { type: 'melee' }), false);
      expect(move?.bonus, source).toBeGreaterThan(0);
      expect(names.has(move!.label), source).toBe(false);
      names.add(move!.label);
    }
  });

  it.each([
    ['stomp', 'melee', undefined, 'HEADSTOMP', 150],
    ['execute_stomp', 'melee', undefined, 'CURB STOMP', 100],
    ['trooper', 'bullet', 'selfPistol', 'LAST RESORT', 250],
    ['scramble_pistol', 'bullet', undefined, 'OVERRIDE', 225],
    ['scramble_grenade', 'explosive', undefined, 'WALKING BOMB', 175],
    ['throwback_frag', 'explosive', 'throwBack', 'RETURN TO SENDER', 150],
    ['throwback_frag', 'explosive', 'punt', 'FIELD GOAL', 250],
    ['grenade', 'explosive', 'bat', 'HOME RUN', 225],
    ['frag', 'explosive', 'airShot', 'SKEET SHOOTER', 300],
    ['grenade', 'explosive', 'groundShot', 'SHORT FUSE', 125],
    ['grenade', 'explosive', 'puntShot', 'DROP GOAL', 450],
    ['bodyBowl', 'crush', 'corpseBowl', 'DEAD WEIGHT', 250],
    ['smg', 'explosive', 'chainBlast', 'DOMINO EFFECT', 200],
  ] as const)('scores %s (%s, %s) once, using the same name and total everywhere', (source, type, trick, label, bonus) => {
    const { k, feed, emit, floatText } = score();
    const event = kill(source, { type, trick });
    expect(countsAsHeadshot(event.damage)).toBe(false);
    const points = 100 + bonus;
    expect(k.onKill(event, 1)).toBe(points);
    expect(k.score).toBe(points);
    expect(feed).toHaveBeenCalledWith(`${label} +${points}`, expect.any(String));
    expect(floatText).toHaveBeenCalledWith(undefined, `+${points} ${label}`, expect.any(String));
    expect(emit).toHaveBeenCalledExactlyOnceWith('score:gain', expect.objectContaining({ reason: label, points }));
  });

  it('keeps a specific move first while stacking the old style and combo bonuses', () => {
    const { k, feed } = score();
    const e = kill('wallKick', { type: 'melee' }, { playerWallRunning: true, playerAirborne: true, distance: 2, gibbed: true });
    expect(k.onKill(e, 5)).toBe((100 + 150 + 75 + 50 + 25) * 1.5);
    expect(feed.mock.calls[0]![0]).toBe('WALL KICK +600');
  });

  it('distinguishes an airborne victim from an airborne shooter', () => {
    const { k, feed } = score();
    k.onKill(kill('smg', { trick: 'airborneTarget' }, { playerAirborne: true, headshot: true }), 1);
    expect(feed.mock.calls[0]![0]).toBe('PULL! +450');
    expect(skillshot(kill('smg', {}, { playerAirborne: true, headshot: true }), false)?.label).toBe('FLYING ACE');
  });

  it('preserves plain headshots and rewards shots through cover or off walls', () => {
    const { k, feed } = score();
    const head = { headshot: true };
    expect(k.onKill(kill('smg', {}, head), 1)).toBe(150);
    expect(feed.mock.calls[0]![0]).toBe('HEADSHOT +150');
    expect(k.onKill(kill('smg', { throughWall: true }, head), 2)).toBe(100 + 50 + 200 + 100);
    expect(feed.mock.calls.at(-1)![0]).toBe('X-RAY VISION +450');
    expect(skillshot(kill('judge', { trick: 'bank' }, head), false)?.label).toBe('CORNER POCKET');
    expect(skillshot(kill('trooper'), false)).toBeUndefined();
  });
});
