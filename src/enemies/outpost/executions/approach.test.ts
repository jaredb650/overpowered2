import { describe, expect, it } from 'vitest';
import { bearing, fromApproach, strokeYaw } from './approach';
import { armCheck } from './armCheck';
import { isSound } from './index';
import { sceneById } from './registry';
import { checkScene } from './scene';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const angles = { front: 0, left: Math.PI / 2, right: -Math.PI / 2, rear: Math.PI };

describe('execution approaches', () => {
  it('wraps across the yaw seam and leaves unsupported scenes alone', () => {
    expect(bearing(Math.sin(-3), Math.cos(-3), 3)).toBeCloseTo(2 * Math.PI - 6);
    const scene = sceneById('grenade');
    expect(fromApproach(scene, Math.PI)).toBe(scene);
  });

  for (const id of ['floorPistol', 'floorKnife', 'pistol', 'knife', 'katanaCuts', 'claymoreSaltire', 'furrowCrosscut'] as const) {
    const base = sceneById(id);
    for (const [side, angle] of Object.entries(angles)) {
      it(`${id} from the ${side} keeps its timing and fits the posed rig`, () => {
        const sc = fromApproach(base, angle);
        const floor = id === 'floorPistol' || id === 'floorKnife';
        if (!floor && side === 'front') {
          expect(sc).toBe(base);
          return;
        }
        expect(sc.approach?.side).toBe(side);
        expect(base.approach).toBeUndefined();
        expect(sc.killAt).toBe(base.killAt);
        expect(checkScene(sc, sounds)).toEqual([]);
        if (floor) {
          expect(sc.ground?.anchor).toBe('head');
          expect(sc.victim.every(k => !k.yaw)).toBe(true);
        }
        if (floor || id === 'pistol' || id === 'knife') {
          const { strike, brace } = sc.approach!;
          expect(sc.contact).toMatchObject({ at: strike!.on, off: strike!.off });
          expect(sc.left.some(k => k.at === brace)).toBe(true);
          for (const cue of sc.cues) {
            if ('mark' in cue) expect(cue.entry).toEqual({ at: strike!.on, off: strike!.off });
          }
        } else {
          expect(strokeYaw(sc, 0.3 - angle)).toBeCloseTo(0.3);
        }
        expect(armCheck(sc, floor ? 'floor' : 'stand', { posed: true }).over).toEqual([]);
      });
    }
  }

  it('keeps the sweep and edge changes aligned at frame rates that straddle contact', () => {
    const brute = sceneById('takedownBrute');
    expect(armCheck(brute, 'back', { posed: true, type: 'brute', dt: 1 / 60 }).over).toEqual([]);
    for (const body of ['stand', 'kneel'] as const) {
      expect(armCheck(sceneById('katanaFace'), body, { posed: true, dt: 1 / 240 }).over).toEqual([]);
      expect(armCheck(sceneById('katanaYSplit'), body, { posed: true, dt: 1 / 30 }).over).toEqual([]);
    }
  });

  it('keeps both the over-shoulder stab and a separate back contact', () => {
    expect(sceneById('takedownStab').contact?.at).toBe('core');
    const direct = sceneById('takedownBack');
    expect(direct.contact?.at).toBe('back');
    expect(direct.kill?.at).toBe('back');
    expect(direct.cues.some(k => 'mark' in k && k.mark === 'back' && k.t === direct.killAt)).toBe(true);
    expect(armCheck(direct, 'back', { posed: true }).over).toEqual([]);
  });
});
