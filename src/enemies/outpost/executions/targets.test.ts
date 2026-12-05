import { describe, expect, it } from 'vitest';
import { BODY_OF, NEVER, execState, inReach, playerMay, type ManFacts } from './targets';

const man = (o: Partial<ManFacts> = {}): ManFacts => ({
  alive: true, id: 'trooper', isBoss: false, machine: false, scriptedNpc: false, pinned: false, carried: false, burning: false,
  nonHostile: false, headOn: true, goreDown: false, surrendered: false, fate: 'none', released: false, cuffed: false, collared: false,
  corner: 'none', fake: null, mortal: false, floored: false, crawlingProne: false, morale: 'steady', attacking: false, executing: false, ...o,
});

describe('who can be executed (A4, spec section 2)', () => {
  it('a surrendered man on his knees: kneeling', () => {
    expect(execState(man({ surrendered: true, fate: 'surrender' }))).toBe('surrendered');
    expect(BODY_OF.surrendered).toBe('kneel');
  });
  it('a cowering man counts as kneeling', () => {
    expect(execState(man({ fate: 'flee', corner: 'cower' }))).toBe('cower');
    expect(BODY_OF.cower).toBe('kneel');
  });
  it('a mortally wounded man on his feet: standing', () => {
    expect(execState(man({ mortal: true }))).toBe('mortal');
    expect(BODY_OF.mortal).toBe('stand');
  });
  it('a floored or crawling man: floor (offered only when a scene lists it)', () => {
    expect(execState(man({ floored: true }))).toBe('floor');
    expect(execState(man({ crawlingProne: true }))).toBe('floor');
    expect(execState(man({ mortal: true, floored: true }))).toBe('floor');
  });
  it('a panicked or broken man with no attack under way', () => {
    expect(execState(man({ morale: 'panicked' }))).toBe('panic');
    expect(execState(man({ morale: 'broken' }))).toBe('panic');
    expect(execState(man({ morale: 'panicked', attacking: true }))).toBeNull();
    expect(execState(man({ morale: 'shaken' }))).toBeNull();
  });
  it('a steady fighting man is not a target', () => {
    expect(execState(man())).toBeNull();
  });
  it('a fake surrenderer only while the pin is still in', () => {
    expect(execState(man({ surrendered: true, fate: 'surrender', fake: 'waiting' }))).toBe('surrendered');
    expect(execState(man({ surrendered: true, fate: 'surrender', fake: 'fumbling' }))).toBe('surrendered');
    expect(execState(man({ surrendered: true, fate: 'surrender', fake: 'pinned' }))).toBeNull();
  });
  it('a goreDown physics ragdoll, rising, or collapsed man is a downed target (stomp)', () => {
    expect(execState(man({ goreDown: true }))).toBe('downed');
    expect(execState(man({ rising: true }))).toBe('downed');
    expect(execState(man({ collapsed: true }))).toBe('downed');
    expect(execState(man({ goreDown: true, floored: true }))).toBe('downed');
    expect(BODY_OF.downed).toBe('downed');
  });
  const never: [string, Partial<ManFacts>][] = [
    ['dead', { alive: false }], ['a boss', { isBoss: true }], ['a machine', { machine: true }], ['a mission NPC', { scriptedNpc: true }],
    ['pinned', { pinned: true }], ['carried', { carried: true }], ['on fire', { burning: true }], ['a Voice Box recruit', { nonHostile: true }],
    ['headless', { headOn: false }], ['cuffed', { cuffed: true }],
    ['collared', { collared: true }], ['a released prisoner', { released: true }], ['already being executed', { executing: true }],
  ];
  for (const [name, o] of never) {
    it(`never ${name}`, () => {
      expect(execState(man({ surrendered: true, fate: 'surrender', ...o }))).toBeNull();
      expect(execState(man({ mortal: true, ...o }))).toBeNull();
      expect(execState(man({ goreDown: true, ...o }))).toBeNull();
    });
  }
  it('never a riot man, shield or no shield, and never a Brute (owner)', () => {
    expect(NEVER.has('riot')).toBe(true);
    expect(NEVER.has('brute')).toBe(true);
    expect(execState(man({ id: 'riot', surrendered: true, fate: 'surrender' }))).toBeNull();
    expect(execState(man({ id: 'brute', mortal: true }))).toBeNull();
  });
});

describe('reach (A3, strict 3D look-at cone)', () => {
  it('2.4 m flat, tight 3D cone at cos 0.82 (~35 deg), at most 0.6 m of height', () => {
    expect(inReach('mortal', 0, 0, 2.4, 1)).toBe(true);
    expect(inReach('mortal', 0, 0, 2.41, 1)).toBe(false);
    expect(inReach('mortal', 1.2, 0, 1.2, 0.82)).toBe(true);
    expect(inReach('mortal', 1.2, 0, 1.2, 0.81)).toBe(false);
    expect(inReach('mortal', 0, 0.6, 1, 1)).toBe(true);
    expect(inReach('mortal', 0, 0.61, 1, 1)).toBe(false);
  });
  it('grounded targets (floor / downed) require looking downward — never triggered while looking straight ahead or up', () => {
    expect(inReach('downed', 0, 0, 1.8, 0.9, -0.5, -1.35)).toBe(true);
    expect(inReach('downed', 0, 0, 1.8, 0.9, 0.0, -1.35)).toBe(false);
    expect(inReach('downed', 0, 0, 1.8, 0.9, 0.3, -1.35)).toBe(false);
    expect(inReach('floor', 0, 0, 2.0, 0.88, -0.45, -1.3)).toBe(true);
    expect(inReach('floor', 0, 0, 2.0, 0.88, 0.0, -1.3)).toBe(false);
  });
  it('panicked men only at arm\'s length: 1.6 m', () => {
    expect(inReach('panic', 0, 0, 1.6, 1)).toBe(true);
    expect(inReach('panic', 0, 0, 1.7, 1)).toBe(false);
  });
});

describe('the player (A4, A10)', () => {
  const p = { alive: true, state: 'ground' as const, parked: false, blocked: false };
  it('alive, on the ground and standing, not parked, single player', () => {
    expect(playerMay(p)).toBe(true);
    expect(playerMay({ ...p, alive: false })).toBe(false);
    expect(playerMay({ ...p, parked: true })).toBe(false);
    expect(playerMay({ ...p, blocked: true })).toBe(false);
  });
  for (const state of ['crouch', 'air', 'slide', 'dash', 'wallrun', 'mantle', 'vault', 'slam', 'climb', 'cling', 'dead'] as const) {
    it(`never while ${state}`, () => expect(playerMay({ ...p, state })).toBe(false));
  }
});
