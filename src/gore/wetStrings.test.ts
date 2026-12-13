import { Bone, Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CharacterInstance } from '../core/contracts';
import { BLOOD_STRIDE } from '../fx/layers/hose';
import { WetStrings } from './wetStrings';

function contact(strings = new WetStrings()) {
  const root = new Group();
  new Group().add(root);
  const body = new Bone(), hand = new Bone();
  root.add(body, hand);
  body.position.set(0, 1.1, 0);
  const anim = { woundHand: 1, leavingWound: -1 };
  const char = { root, bones: [body, hand], anim } as unknown as CharacterInstance;
  const local = new Vector3(0, 0.01, 0.01);
  strings.touch(char, 0, local, 1, local, 1);
  const draw = (x: number, now = 2, limit = 12) => {
    hand.position.set(x, 1.1, 0);
    root.updateMatrixWorld(true);
    const out = new Float32Array(12 * BLOOD_STRIDE).fill(99);
    const count = strings.append(out, 0, limit, now);
    return { out, count };
  };
  const release = () => { anim.woundHand = -1; anim.leavingWound = 1; };
  return { draw, release, anim, char, strings };
}

describe('release of a wet glove', () => {
  it('hands the falling bead to the world exactly once and keeps both recoiling ends', () => {
    const c = contact();
    let sent = 0;
    c.strings.release = (p, v) => {
      expect(p.x).toBeCloseTo(0.12);
      expect(v.x).toBeGreaterThan(0);
      sent++;
      return true;
    };
    c.release();
    c.draw(0.1);
    expect(c.draw(0.24, 2.04).count).toBe(6);
    expect(c.draw(0.32, 2.15).count).toBe(0);
    expect(sent).toBe(1);
  });

  it('uses the two moving surface points only during release and thins in between', () => {
    const c = contact();
    expect(c.draw(0.1, 1.9).count).toBe(0);
    c.release();
    expect(c.draw(0.005).count).toBe(0);
    const { out, count } = c.draw(0.15, 2.04);
    expect(count).toBe(7);
    expect(out[0]).toBeCloseTo(0);
    expect(out[1]).toBeCloseTo(1.11);
    expect(out[2]).toBeCloseTo(0.01);
    expect(out[6 * BLOOD_STRIDE]).toBeCloseTo(0.15);
    expect(out[3 * BLOOD_STRIDE + 1]).toBeLessThan(out[1]!);
    expect(-out[2 * BLOOD_STRIDE + 6]!).toBeLessThan(-out[6]!);
  });

  it('pinches into two separate ends and one falling bead, then expires', () => {
    const c = contact();
    c.release();
    c.draw(0.1);
    const snapped = c.draw(0.24, 2.04);
    expect(snapped.count).toBe(8);
    for (const i of [0, 3, 6]) expect(snapped.out[i * BLOOD_STRIDE + 5]).toBe(1);
    const bead = c.draw(0.35, 2.14);
    expect(bead.count).toBe(2);
    expect(snapped.out[6 * BLOOD_STRIDE + 1]! - bead.out[1]!).toBeCloseTo(0.04905);
    expect(c.draw(0.35, 2.3).count).toBe(0);
  });

  it('never takes the space of a stream, or emits a partial strand', () => {
    const c = contact();
    c.release();
    const limited = c.draw(0.1, 2, 6);
    expect(limited.count).toBe(0);
    expect(limited.out.every(n => n === 99)).toBe(true);
    const bead = c.draw(0.26, 2.05, 2);
    expect(bead.count).toBe(2);
    expect(bead.out.slice(2 * BLOOD_STRIDE).every(n => n === 99)).toBe(true);
  });

  it('cancels on a cut, scene handoff, detached body, teleport and reset', () => {
    for (const action of ['cut', 'scene', 'detach', 'teleport', 'clear']) {
      const c = contact();
      c.release();
      c.strings.forget(c.char, new Uint8Array([0, 0, 1]));
      expect(c.draw(0.09).count).toBe(7);
      if (action === 'cut') c.strings.forget(c.char, new Uint8Array([0, 1]));
      if (action === 'scene') c.anim.leavingWound = -1;
      if (action === 'detach') c.char.root.removeFromParent();
      if (action === 'teleport') c.draw(3, 2.04);
      if (action === 'clear') c.strings.clear();
      expect(c.draw(0.12, 2.07).count).toBe(0);
    }
  });
});
