import { describe, expect, it } from 'vitest';
import { BODY_OF, NEVER, NEVER_TAKEDOWN, canTakedown, execState, inReach, playerMay, type ManFacts } from './targets';
import { allowedScenes } from './pick';
import { SCENES } from './registry';
import type { PickFacts } from './scene';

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
  it('a goreDown physics ragdoll or rising man is only a downed target when ALSO hurt, dazed, or compromised (no Sparta-kick freebie)', () => {
    // 100%-HP unhurt, non-dazed soldier just Sparta-kicked onto the floor is NOT a free instant-stomp!
    expect(execState(man({ goreDown: true }))).toBeNull();
    expect(execState(man({ goreDown: true, healthFrac: 1.0 }))).toBeNull();
    expect(execState(man({ goreDown: true, healthFrac: 0.61 }))).toBeNull();
    expect(execState(man({ goreDown: true, stagger: 0.25 }))).toBeNull();
    expect(execState(man({ rising: true, healthFrac: 1.0 }))).toBeNull();

    // Compromised downed/rising enemies ARE valid `downed` (stomp) targets:
    expect(execState(man({ goreDown: true, healthFrac: 0.60 }))).toBe('downed');
    expect(execState(man({ goreDown: true, dazed: true }))).toBe('downed');
    expect(execState(man({ goreDown: true, stagger: 0.26 }))).toBe('downed');
    expect(execState(man({ goreDown: true, injured: true }))).toBe('downed');
    expect(execState(man({ goreDown: true, limbLost: true }))).toBe('downed');
    expect(execState(man({ goreDown: true, morale: 'panicked' }))).toBe('downed');
    expect(execState(man({ goreDown: true, morale: 'broken' }))).toBe('downed');
    expect(execState(man({ goreDown: true, floored: true }))).toBe('downed');
    expect(execState(man({ rising: true, healthFrac: 0.50 }))).toBe('downed');
    expect(execState(man({ rising: true, dazed: true }))).toBe('downed');
    expect(BODY_OF.downed).toBe('downed');
  });
  it('standing Doom-style glory-kill openings: dazed/flashed/concussed OR badly hurt (<= 40% HP)', () => {
    expect(execState(man({ dazed: true, healthFrac: 1.0 }))).toBe('hurt');
    expect(execState(man({ healthFrac: 0.40 }))).toBe('hurt');
    expect(execState(man({ healthFrac: 0.25, attacking: true }))).toBe('hurt');
    expect(execState(man({ healthFrac: 0.41 }))).toBeNull();
    expect(execState(man({ healthFrac: 0.30, airborne: true }))).toBeNull();
    expect(BODY_OF.hurt).toBe('stand');
  });
  const never: [string, Partial<ManFacts>][] = [
    ['dead', { alive: false }], ['a boss', { isBoss: true }], ['a machine', { machine: true }], ['a mission NPC', { scriptedNpc: true }],
    ['pinned', { pinned: true }], ['carried', { carried: true }], ['on fire', { burning: true }], ['a Voice Box recruit', { nonHostile: true }],
    ['headless', { headOn: false }], ['cuffed', { cuffed: true }], ['airborne', { airborne: true }],
    ['collared', { collared: true }], ['a released prisoner', { released: true }], ['already being executed', { executing: true }],
  ];
  for (const [name, o] of never) {
    it(`never ${name}`, () => {
      expect(execState(man({ surrendered: true, fate: 'surrender', ...o }))).toBeNull();
      expect(execState(man({ mortal: true, ...o }))).toBeNull();
      expect(execState(man({ dazed: true, ...o }))).toBeNull();
      expect(execState(man({ goreDown: true, healthFrac: 0.5, ...o }))).toBeNull();
    });
  }
  it('never a riot man, shield or no shield; Brutes allow executions + takedownBrute, excluding takedownStab/Slit and boneSpear (owner)', () => {
    expect(NEVER.has('riot')).toBe(true);
    expect(NEVER.has('brute')).toBe(false);
    expect(NEVER_TAKEDOWN.has('riot')).toBe(true);
    expect(NEVER_TAKEDOWN.has('brute')).toBe(false);
    expect(execState(man({ id: 'riot', surrendered: true, fate: 'surrender' }))).toBeNull();
    expect(execState(man({ id: 'riot', dazed: true }))).toBeNull();
    expect(execState(man({ id: 'brute', mortal: true }))).toBe('mortal');
    expect(execState(man({ id: 'brute', healthFrac: 0.3 }))).toBe('hurt');
    expect(execState(man({ id: 'brute', surrendered: true, fate: 'surrender' }))).toBe('surrendered');
    expect(execState(man({ id: 'brute', floored: true }))).toBe('floor');
    expect(execState(man({ id: 'brute', goreDown: true, healthFrac: 0.5 }))).toBe('downed');
    expect(canTakedown(man({ id: 'brute' }))).toBe(true);
    expect(canTakedown(man({ id: 'riot' }))).toBe(false);
    expect(canTakedown(man({ id: 'trooper' }))).toBe(true);

    const base = (o: Partial<PickFacts>): PickFacts => ({
      body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: true,
      weapon: 'smg', type: 'brute', energy: false, armed: true, ...o,
    });
    const bruteAllowed = new Set<string>();
    const combos: Partial<PickFacts>[] = [
      { body: 'stand', state: 'mortal', weapon: 'smg' },
      { body: 'kneel', state: 'surrendered', weapon: 'smg' },
      { body: 'floor', state: 'floor', weapon: 'smg' },
      { body: 'downed', state: 'downed', weapon: 'smg' },
      { body: 'back', state: 'takedown', weapon: 'smg' },
      { body: 'stand', state: 'mortal', weapon: 'sword' },
      { body: 'kneel', state: 'surrendered', weapon: 'sword' },
      { body: 'floor', state: 'floor', weapon: 'sword' },
      { body: 'downed', state: 'downed', weapon: 'sword' },
      { body: 'back', state: 'takedown', weapon: 'sword' },
    ];
    for (const c of combos) {
      for (const s of allowedScenes(SCENES, base(c))) bruteAllowed.add(s.id);
    }
    const excluded = ['boneSpear', 'takedownStab', 'takedownSlit'];
    for (const id of excluded) expect(bruteAllowed.has(id)).toBe(false);
    expect(bruteAllowed.has('takedownBrute')).toBe(true);
    expect(bruteAllowed.size).toBe(SCENES.length - excluded.length);
    // Brute back-facing pool is strictly takedownBrute (even with katana in hand).
    expect(allowedScenes(SCENES, base({ type: 'brute', body: 'back', state: 'takedown', weapon: 'sword' })).map(s => s.id)).toEqual(['takedownBrute']);
    // Trooper keeps boneSpear + standard takedowns and never gets takedownBrute.
    expect(allowedScenes(SCENES, base({ type: 'trooper', body: 'stand', state: 'mortal' })).some(s => s.id === 'boneSpear')).toBe(true);
    expect(allowedScenes(SCENES, base({ type: 'trooper', body: 'back', state: 'takedown' })).map(s => s.id).sort()).toEqual(['takedownSlit', 'takedownStab']);
  });
});

describe('reach (A3, forgiving 3D look-at cone)', () => {
  it('2.8 m flat, 3D cone at cos 0.72 (~44 deg), at most 0.85 m of height', () => {
    expect(inReach('mortal', 0, 0, 2.8, 1)).toBe(true);
    expect(inReach('mortal', 0, 0, 2.81, 1)).toBe(false);
    expect(inReach('hurt', 0, 0, 2.75, 0.72)).toBe(true);
    expect(inReach('mortal', 1.2, 0, 1.2, 0.72)).toBe(true);
    expect(inReach('mortal', 1.2, 0, 1.2, 0.71)).toBe(false);
    expect(inReach('mortal', 0, 0.85, 1, 1)).toBe(true);
    expect(inReach('mortal', 0, 0.86, 1, 1)).toBe(false);
  });
  it('grounded targets (floor / downed) require looking downward — never triggered while looking straight ahead or up', () => {
    expect(inReach('downed', 0, 0, 2.2, 0.75, -0.4, -1.35)).toBe(true);
    expect(inReach('downed', 0, 0, 1.8, 0.9, 0.0, -1.35)).toBe(false);
    expect(inReach('downed', 0, 0, 1.8, 0.9, 0.3, -1.35)).toBe(false);
    expect(inReach('floor', 0, 0, 2.5, 0.74, -0.45, -1.3)).toBe(true);
    expect(inReach('floor', 0, 0, 2.0, 0.88, 0.0, -1.3)).toBe(false);
  });
  it('panicked men at 2.2 m reach', () => {
    expect(inReach('panic', 0, 0, 2.2, 1)).toBe(true);
    expect(inReach('panic', 0, 0, 2.25, 1)).toBe(false);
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
