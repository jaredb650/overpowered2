/**
 * The katana executions switch (registry.ts `KATANA_EXECUTIONS`, owner 2026-12-06). Off: no katana scene is ever offered,
 * so with the katana in hand the ordinary scenes play and the stomp stays the downed finisher; the rear takedowns stay on
 * with any weapon. On: the katana's own set plays, as built. Both states are checked through the real pick.
 */
import { describe, expect, it } from 'vitest';
import type { WeaponId } from '../../../core/gameplay';
import { allowedScenes, pickScene } from './pick';
import { KATANA_EXECUTIONS, SCENES, isKatanaScene, scenesInPlay } from './registry';
import { EXEC_IDS, KATANA_IDS, TAKEDOWN_IDS, type ExecId, type ExecScene, type ExecState, type PickFacts } from './scene';
import { BODY_OF } from './targets';

const STATES: readonly ExecState[] = ['surrendered', 'cower', 'mortal', 'hurt', 'panic', 'floor', 'downed', 'takedown'];

const facts = (state: ExecState, weapon: WeaponId): PickFacts => ({
  body: BODY_OF[state], state, headWhole: true, armR: true, armL: true, lane: true, weapon, type: 'trooper',
  energy: false, armed: true,
});

/** Every scene the pick can return for this man, over a sweep of rolls and with each scene as the last one played. */
function picks(scenes: readonly ExecScene[], f: PickFacts): Set<ExecId> {
  const allowed = allowedScenes(scenes, f);
  const out = new Set<ExecId>();
  const recents: ExecId[][] = [[], ...allowed.map(s => [s.id])];
  for (const recent of recents) for (let i = 0; i < 50; i++) {
    const s = pickScene(allowed, f, recent, null, (i + 0.5) / 50);
    if (s) out.add(s.id);
  }
  return out;
}

describe('the katana executions switch', () => {
  it('is on: the katana scenes are finished and offered in the game', () => {
    expect(KATANA_EXECUTIONS).toBe(true);
  });

  it('off: the game is offered every scene but the katana scenes; on: every scene file', () => {
    const off = scenesInPlay(false).map(s => s.id);
    expect(off).toEqual(EXEC_IDS.filter(id => !KATANA_IDS.includes(id)));
    for (const id of KATANA_IDS) expect(off).not.toContain(id);
    for (const id of TAKEDOWN_IDS) expect(off).toContain(id);
    expect(scenesInPlay(true)).toBe(SCENES);
    expect(scenesInPlay()).toEqual(scenesInPlay(KATANA_EXECUTIONS));
    expect(SCENES.filter(isKatanaScene).map(s => s.id)).toEqual(KATANA_IDS);
  });

  it('off, katana in hand: never a katana scene; the stomp finishes the downed; ordinary scenes for the rest', () => {
    const scenes = scenesInPlay(false);
    for (const state of STATES) {
      const got = picks(scenes, facts(state, 'sword'));
      for (const id of got) expect(id.startsWith('katana'), `${state}: ${id}`).toBe(false);
      // The same scenes as with a gun the katana plan never touched (an SMG): the katana changes nothing.
      expect([...got].sort(), state).toEqual([...picks(scenes, facts(state, 'smg'))].sort());
    }
    expect(picks(scenes, facts('downed', 'sword'))).toEqual(new Set(['stomp']));
    expect([...picks(scenes, facts('surrendered', 'sword'))].some(id => id === 'knife' || id === 'pistol' || id === 'headRip')).toBe(true);
    expect(picks(scenes, facts('takedown', 'sword'))).toEqual(new Set(['takedownStab', 'takedownBack', 'takedownSlit']));
    expect(picks(scenes, { ...facts('takedown', 'sword'), type: 'brute' })).toEqual(new Set(['takedownBrute']));
  });

  it('off, the takedowns stay on with any weapon', () => {
    const scenes = scenesInPlay(false);
    for (const weapon of ['sword', 'knife', 'smg', 'ultramag', 'rocket', 'crowbar'] as WeaponId[]) {
      expect(picks(scenes, facts('takedown', weapon)), weapon).toEqual(new Set(['takedownStab', 'takedownBack', 'takedownSlit']));
      expect(picks(scenes, { ...facts('takedown', weapon), type: 'brute' }), weapon).toEqual(new Set(['takedownBrute']));
    }
  });

  it('on, katana in hand: the katana plays its own set (both ground scenes for the downed), and the takedowns still play from behind', () => {
    const scenes = scenesInPlay(true);
    expect(picks(scenes, facts('downed', 'sword'))).toEqual(new Set(['katanaStab', 'katanaReversal']));
    for (const state of ['surrendered', 'mortal', 'panic'] as ExecState[]) {
      const got = picks(scenes, facts(state, 'sword'));
      expect(got.size, state).toBeGreaterThan(0);
      for (const id of got) expect(KATANA_IDS, `${state}: ${id}`).toContain(id);
    }
    expect(picks(scenes, facts('takedown', 'sword'))).toEqual(new Set(['takedownStab', 'takedownBack', 'takedownSlit']));
    expect(picks(scenes, { ...facts('takedown', 'sword'), type: 'brute' })).toEqual(new Set(['takedownBrute']));
    // Any other weapon never sees a katana scene, on or off.
    for (const state of STATES) for (const id of picks(scenes, facts(state, 'smg'))) expect(id.startsWith('katana')).toBe(false);
  });
});
