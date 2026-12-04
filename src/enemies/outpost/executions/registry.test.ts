/**
 * The scene contract over the registry (build plan A18, S20): keys in time order, one kill, drawAt before a length of at most
 * 1.6 s, every sound a catalog id, every framing in range, both hands off the screen by drawAt, no keyed hand past REACH.
 * Every scene file is checked, the placeholders included, so a scene builder's file fails here before it reaches the game.
 */
import { describe, expect, it } from 'vitest';
import { isSound } from './index';
import { placeholder } from './placeholder';
import { SCENES } from './registry';
import { EXEC_IDS, checkScene, type ExecScene } from './scene';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
/**
 * The bad scenes below are built from a fixture of their own (the placeholder), never from a scene file: those are the scene
 * builders' and change under them (a real pistol scene has other times and cues).
 */
const fixture = (): ExecScene => placeholder('pistol');

describe('the execution registry', () => {
  it('holds all six scene files, one each', () => {
    expect(SCENES.map(s => s.id)).toEqual(EXEC_IDS);
  });
  for (const s of SCENES) {
    it(`${s.id} keeps the scene contract`, () => {
      expect(checkScene(s, sounds)).toEqual([]);
    });
  }
  it('the check finds what is wrong', () => {
    const bad: ExecScene = {
      ...fixture(), length: 2, drawAt: 2.1, fov: 90,
      cues: [{ t: 0.3, sound: 'no_such_sound' }, { t: 0.1, shake: 0.2 }],
      framing: { stand: { dist: 0.9, aim: 'collar', drop: 0 } }, bodies: ['stand', 'kneel'],
    };
    const problems = checkScene(bad, sounds).join('\n');
    expect(problems).toMatch(/cues keys out of time order/);
    expect(problems).toMatch(/length 2/);
    expect(problems).toMatch(/drawAt/);
    expect(problems).toMatch(/fov 90/);
    expect(problems).toMatch(/stand dist 0.9/);
    expect(problems).toMatch(/body kneel has no framing/);
    expect(problems).toMatch(/no_such_sound/);
  });
  it('rejects a hook-driven scene that cannot reach its kill, and accepts one that can', () => {
    const base: ExecScene = { ...fixture(), placeholder: false, kill: null, tail: 1, killAt: 1.2 };
    // No hook at all: nothing can deal the kill (`killed` runs after one and deals none).
    expect(checkScene({ ...base, hooks: { killed: () => {} } }, sounds).join('\n')).toMatch(/no frame or cue hook can deal it/);
    // A kill time past the scene and its tail.
    expect(checkScene({ ...base, killAt: 3, hooks: { frame: () => {} } }, sounds).join('\n')).toMatch(/past the scene and its tail/);
    // Only a cue hook, and no call cue to run it.
    expect(checkScene({ ...base, hooks: { cue: () => {} } }, sounds).join('\n')).toMatch(/no call cue/);
    // A frame hook inside the tail: fine.
    expect(checkScene({ ...base, hooks: { frame: () => {} } }, sounds)).toEqual([]);
    // Its own kill after the player is free: wrong.
    expect(checkScene({ ...fixture(), killAt: 0.5 }, sounds).join('\n')).toMatch(/after the player is free/);
  });
  it('the pistol is the right hand\'s, always', () => {
    const left: ExecScene = { ...fixture(), props: [{ t: 0, prop: 'pistol', hand: 'L', show: true }] };
    expect(checkScene(left, sounds).join('\n')).toMatch(/pistol in the left hand/);
  });
});
