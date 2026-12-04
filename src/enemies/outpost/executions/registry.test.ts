/**
 * The scene contract over the registry (build plan A18, S20): keys in time order, one kill, drawAt before a length of at most
 * 1.6 s, every sound a catalog id, every framing in range, both hands off the screen by drawAt, no keyed hand past REACH.
 * Every scene file is checked, the placeholders included, so a scene builder's file fails here before it reaches the game.
 */
import { describe, expect, it } from 'vitest';
import { isSound } from './index';
import { SCENES } from './registry';
import { EXEC_IDS, checkScene, type ExecScene } from './scene';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;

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
      ...SCENES[0]!, length: 2, drawAt: 2.1, fov: 90,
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
});
