import { describe, expect, it } from 'vitest';
import { BODY_OF, NEVER, NEVER_TAKEDOWN, PRISONER_REACH, canTakedown, execState, inReach, playerMay, type ManFacts } from './targets';
import { recoveryPose } from '../../../characters/animation/getUp';
import { allowedScenes, pickScene } from './pick';
import { SCENES } from './registry';
import type { PickFacts } from './scene';
import { KICK, kickBodyRadius } from '../../../weapons/melee/kickData';

const man = (o: Partial<ManFacts> = {}): ManFacts => ({
  alive: true, id: 'trooper', isBoss: false, machine: false, scriptedNpc: false, pinned: false, carried: false, burning: false,
  nonHostile: false, headOn: true, goreDown: false, surrendered: false, fate: 'none', released: false, cuffed: false, collared: false,
  corner: 'none', fake: null, mortal: false, floored: false, crawlingProne: false, morale: 'steady', attacking: false, executing: false, ...o,
});

describe('who can be executed (A4, spec section 2)', () => {
  it('a surrendered man on his knees: kneeling (including transition before onSurrender runs)', () => {
    expect(execState(man({ surrendered: true, fate: 'surrender' }))).toBe('surrendered');
    expect(execState(man({ surrendered: false, fate: 'surrender' }))).toBe('surrendered');
    expect(canTakedown(man({ surrendered: false, fate: 'surrender' }))).toBe(false);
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
  it('fire alone opens a standing execution or a grounded finisher, preserving the actual body state', () => {
    const burning = man({ burning: true, healthFrac: 1 });
    expect(execState(burning)).toBe('hurt');
    expect(execState({ ...burning, goreDown: true })).toBe('downed');
    expect(execState({ ...burning, floored: true })).toBe('floor');
    expect(execState({ ...burning, recovery: 'fours' })).toBe('fours');
    expect(execState({ ...burning, airborne: true })).toBeNull();
    expect(execState({ ...burning, nonHostile: true })).toBeNull();
  });
  const never: [string, Partial<ManFacts>][] = [
    ['dead', { alive: false }], ['a boss', { isBoss: true }], ['a machine', { machine: true }], ['a mission NPC', { scriptedNpc: true }],
    ['pinned', { pinned: true }], ['carried', { carried: true }], ['a Voice Box recruit', { nonHostile: true }],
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
  it('a grounded Elite allows only the slow scenes, whatever is in hand; nobody else ever gets them', () => {
    const facts = (o: Partial<PickFacts>): PickFacts => ({
      body: 'downed', state: 'downed', headWhole: true, armR: true, armL: true, lane: true, weapon: 'smg', type: 'trooper', energy: false, armed: false, elite: true, ...o,
    });
    const slow = ['eliteHeadRip', 'elitePress', 'eliteSlam', 'eliteSmash'];
    for (const body of ['downed', 'floor', 'fours'] as const) for (const weapon of ['smg', 'sword', 'greatsword'] as const) {
      expect(allowedScenes(SCENES, facts({ body, state: body, weapon })).map(x => x.id).sort()).toEqual(slow);
      expect(allowedScenes(SCENES, facts({ body, state: body, weapon, elite: false })).some(x => x.grip)).toBe(false);
    }
    expect(allowedScenes(SCENES, facts({ body: 'stand', state: 'hurt' })).some(x => x.grip)).toBe(false);
    // Lost his nerve while he lay there: finished on the floor, not knelt up as a prisoner.
    expect(execState(man({ id: 'elite_trooper', goreDown: true, healthFrac: 0.4, fate: 'surrender' }))).toBe('downed');
  });

  it('offers riot men; Brutes allow executions + takedownBrute, excluding takedownStab/Slit and boneSpear (owner)', () => {
    expect(NEVER.has('riot')).toBe(false);
    expect(NEVER.has('brute')).toBe(false);
    expect(NEVER_TAKEDOWN.has('riot')).toBe(false);
    expect(NEVER_TAKEDOWN.has('brute')).toBe(false);
    expect(execState(man({ id: 'riot', surrendered: true, fate: 'surrender' }))).toBe('surrendered');
    expect(execState(man({ id: 'riot', dazed: true }))).toBe('hurt');
    expect(execState(man({ id: 'brute', mortal: true }))).toBe('mortal');
    expect(execState(man({ id: 'brute', healthFrac: 0.3 }))).toBe('hurt');
    expect(execState(man({ id: 'brute', surrendered: true, fate: 'surrender' }))).toBe('surrendered');
    expect(execState(man({ id: 'brute', floored: true }))).toBe('floor');
    expect(execState(man({ id: 'brute', goreDown: true, healthFrac: 0.5 }))).toBe('downed');
    expect(canTakedown(man({ id: 'brute' }))).toBe(true);
    expect(canTakedown(man({ id: 'riot' }))).toBe(true);
    expect(canTakedown(man({ id: 'trooper' }))).toBe(true);

    const base = (o: Partial<PickFacts>): PickFacts => ({
      body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: true,
      weapon: 'smg', type: 'brute', energy: false, armed: true, ...o,
    });
    const bruteAllowed = new Set<string>();
    const combos: Partial<PickFacts>[] = [
      { body: 'fours', state: 'fours', weapon: 'smg' },
      { body: 'fours', state: 'fours', weapon: 'ultramag' },
      { body: 'fours', state: 'fours', weapon: 'sword' },
      { body: 'fours', state: 'fours', weapon: 'greatsword' },
      { body: 'fours', state: 'fours', weapon: 'furrow', bayonet: true },
      { body: 'stand', state: 'mortal', weapon: 'furrow', bayonet: true },
      { body: 'kneel', state: 'surrendered', weapon: 'furrow', bayonet: true },
      { body: 'floor', state: 'floor', weapon: 'furrow', bayonet: true },
      { body: 'downed', state: 'downed', weapon: 'furrow', bayonet: true },
      { body: 'stand', state: 'mortal', weapon: 'smg' },
      { body: 'kneel', state: 'surrendered', weapon: 'smg' },
      // From behind a crawling man with both legs on (the whip snap's own facts).
      { body: 'floor', state: 'floor', weapon: 'smg', behind: true, legs: true },
      { body: 'floor', state: 'floor', weapon: 'smg' },
      { body: 'downed', state: 'downed', weapon: 'smg' },
      { body: 'back', state: 'takedown', weapon: 'smg' },
      { body: 'stand', state: 'mortal', weapon: 'sword' },
      { body: 'kneel', state: 'surrendered', weapon: 'sword' },
      { body: 'floor', state: 'floor', weapon: 'sword' },
      { body: 'downed', state: 'downed', weapon: 'sword' },
      { body: 'back', state: 'takedown', weapon: 'sword' },
      { body: 'air', state: 'hurt', weapon: 'smg' },
      { body: 'air', state: 'hurt', weapon: 'sword' },
      { body: 'stand', state: 'mortal', weapon: 'greatsword' },
      { body: 'kneel', state: 'surrendered', weapon: 'greatsword' },
      { body: 'floor', state: 'floor', weapon: 'greatsword' },
      { body: 'downed', state: 'downed', weapon: 'greatsword' },
    ];
    for (const c of combos) {
      for (const s of allowedScenes(SCENES, base(c))) bruteAllowed.add(s.id);
    }
    const excluded = ['boneSpear', 'spearHand', 'handshake', 'pullStart', 'takedownStab', 'takedownBack', 'takedownSlit'];
    for (const id of excluded) expect(bruteAllowed.has(id)).toBe(false);
    expect(bruteAllowed.has('takedownBrute')).toBe(true);
    expect(bruteAllowed.size).toBe(SCENES.filter(x => !x.grip && !x.haul).length - excluded.length);
    // Brute back-facing pool is strictly takedownBrute (even with katana in hand).
    expect(allowedScenes(SCENES, base({ type: 'brute', body: 'back', state: 'takedown', weapon: 'sword' })).map(s => s.id)).toEqual(['takedownBrute']);
    // Trooper keeps boneSpear + standard takedowns and never gets takedownBrute.
    expect(allowedScenes(SCENES, base({ type: 'trooper', body: 'stand', state: 'mortal' })).some(s => s.id === 'boneSpear')).toBe(true);
    expect(allowedScenes(SCENES, base({ type: 'trooper', body: 'back', state: 'takedown' })).map(s => s.id).sort()).toEqual(['takedownBack', 'takedownSlit', 'takedownStab']);
  });
});

describe('reach (A3, matches basic Sparta kick hitbox)', () => {
  it('uses KICK.reach + kickBodyRadius, horizontal KICK.minDot (0.35), and KICK.verticalReach (1.85 m)', () => {
    const trooperR = kickBodyRadius(0.45);
    expect(trooperR).toBeCloseTo(0.405, 6);
    expect(inReach('mortal', 0, 0, KICK.reach + 0.4, 1)).toBe(true);
    expect(inReach('mortal', 0, 0, KICK.reach + 0.41, 1)).toBe(false);
    expect(inReach('hurt', 0, 0, KICK.reach + trooperR, KICK.minDot, trooperR)).toBe(true);
    expect(inReach('hurt', 0, 0, KICK.reach + trooperR + 0.01, 1, trooperR)).toBe(false);
    expect(inReach('mortal', 0, 0, 2.2, KICK.minDot)).toBe(true);
    expect(inReach('mortal', 0, 0, 2.2, KICK.minDot - 0.01)).toBe(false);
    expect(inReach('mortal', 0, KICK.verticalReach, 1, 1)).toBe(true);
    expect(inReach('mortal', 0, KICK.verticalReach + 0.01, 1, 1)).toBe(false);
  });
  it('expands horizontal cone to KICK.pointBlankDot (-0.05) inside KICK.pointBlank + radius', () => {
    expect(inReach('hurt', 0, 0, KICK.pointBlank + 0.4, KICK.pointBlankDot)).toBe(true);
    expect(inReach('hurt', 0, 0, KICK.pointBlank + 0.4, KICK.pointBlankDot - 0.01)).toBe(false);
    expect(inReach('hurt', 0, 0, KICK.pointBlank + 0.45, 0.2)).toBe(false);
  });
  it('covers grounded targets (floor / downed) across full Sparta kick vertical reach without a downward-pitch gate', () => {
    expect(inReach('downed', 0, -1.17, 2.2, KICK.minDot)).toBe(true);
    expect(inReach('downed', 0, -1.85, 1.8, 1)).toBe(true);
    expect(inReach('downed', 0, -1.86, 1.8, 1)).toBe(false);
    expect(inReach('floor', 0, -1.17, 2.95, 0.5)).toBe(true);
    expect(inReach('floor', 0, -1.17, 2.2, 0.34)).toBe(false);
  });
  it('panicked men share full Sparta kick reach, and surrendered covers full PRISONER_REACH (3.1 m)', () => {
    expect(inReach('panic', 0, 0, KICK.reach + 0.4, 1)).toBe(true);
    expect(inReach('panic', 0, 0, KICK.reach + 0.41, 1)).toBe(false);
    const sniperR = kickBodyRadius(0.42);
    expect(KICK.reach + sniperR).toBeLessThan(PRISONER_REACH);
    expect(inReach('surrendered', 0, -0.42, PRISONER_REACH, KICK.minDot, sniperR)).toBe(true);
    expect(inReach('surrendered', 0, -0.42, PRISONER_REACH + 0.02, 1, sniperR)).toBe(false);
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

describe('executions on the way up', () => {
  it('tracks partial prone recoveries and does not put a seated man on hands and knees', () => {
    const state = (kind: 'prone' | 'supine', t: number) =>
      execState(man({ healthFrac: .5, rising: true, recovery: recoveryPose(kind, t) }));
    expect([0, .24, .46, .65, .84].map(t => state('prone', t))).toEqual(['downed', 'fours', 'fours', 'fours', 'hurt']);
    expect([.24, .46, .72].map(t => state('supine', t))).toEqual(['downed', 'downed', 'hurt']);
    expect(recoveryPose('crawl', .32)).toBeNull();
    expect(recoveryPose(null, .33)).toBeNull();
  });
  it('keeps the downed gate, preserves physics ownership and excludes rear takedowns', () => {
    const recovery = { recovery: 'fours' as const, rising: true };
    expect(execState(man(recovery))).toBeNull();
    expect(canTakedown(man(recovery))).toBe(false);
    expect(execState(man({ ...recovery, dazed: true, goreDown: true }))).toBe('downed');
    expect(execState(man({ ...recovery, dazed: true, airborne: true }))).toBeNull();
    expect(execState(man({ ...recovery, dazed: true, floored: true }))).toBe('fours');
  });
  it('reserves this pool for braced targets and selects the equipped take, or either kick', () => {
    const pick = (weapon: PickFacts['weapon'], roll = .5, tackerStock = false) => {
      const facts: PickFacts = { weapon, tackerStock, state: 'fours', body: BODY_OF.fours, armR: true, armL: true,
        headWhole: true, lane: true, type: 'trooper' };
      return pickScene(allowedScenes(SCENES, facts), facts, [], null, roll)!;
    };
    expect(pick('knife', 0).id).toBe('foursFace');
    expect(pick('rocket', .99).id).toBe('foursFace');
    expect(pick('gimlet')).toMatchObject({ id: 'foursStock', killAt: .55, length: 1.5 });
    expect(pick('ultramag')).toMatchObject({ id: 'foursPistol', killAt: .45, length: 1.3 });
    expect(pick('tacker').id).toBe('foursPistol');
    expect(pick('tacker', .5, true).id).toBe('foursStock');
    expect(pick('sword').id).toBe('katanaFours');
    expect(pick('greatsword').id).toBe('claymoreFours');
    for (const sc of SCENES.filter(s => s.fours)) {
      expect(sc.bodies).toEqual(['fours']);
      expect(sc.ragdollAt!).toBeGreaterThan(sc.killAt);
      expect(sc.ragdollAt!).toBeLessThan(sc.drawAt);
    }
  });
});
