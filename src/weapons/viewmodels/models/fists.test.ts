import { describe, expect, it } from 'vitest';
import { MELEE, PUNCHES, type MeleeSwing } from '../../melee/data';
import { Anim } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { fistsDef } from './fists';

const jab = MELEE.fists.chain[0]!;

function hands() {
  const def = fistsDef(new Kit({ decalRegions: {} } as VmMaterials));
  const a = new Anim();
  const { gripL, gripR } = def.model.sockets;
  const pose = (state: Partial<Anim>) => def.animate(Object.assign(a, state));
  const punch = (s: MeleeSwing, u: number, contact = -1) => pose({
    swing: s.move, swingSeconds: s.seconds, load: null, impact: s.impact!, swingP: u, contact,
  });
  pose({});
  return { left: gripL!, right: gripR!, pose, punch };
}

describe('bare-handed punches', () => {
  for (const [load, minDepth, lead] of [
    [null, 0.8, true], ['up', 0.88, false], ['left', 0.62, true], ['right', 0.62, false],
    ['overhead', 0.77, false], ['thrust', 0.6, false],
  ] as const) {
    const swing = load ? PUNCHES[load] : jab;
    it(`${swing.move} extends on the hit frame, keeps the other glove high and recovers`, () => {
      const { left, right, pose, punch } = hands();
      const l = left.position.clone();
      const r = right.position.clone();
      if (load) pose({ swing: 'load', load, swingP: 0.14 });
      punch(swing, swing.impact!);
      expect(-(lead ? left : right).position.z).toBeGreaterThan(minDepth);
      expect((lead ? right : left).position.y).toBeGreaterThan(-0.13);
      punch(swing, 1);
      expect(left.position.distanceTo(l)).toBeLessThan(1e-6);
      expect(right.position.distanceTo(r)).toBeLessThan(1e-6);
    });
  }

  it('continues from the visible pose when a short load becomes a jab or a punch is cut short by guard', () => {
    const { left, right, pose, punch } = hands();
    function transition(next: () => void) {
      const wrists = () => [left, right].map(wrist => [...wrist.position, ...wrist.quaternion]);
      const before = wrists();
      next();
      expect(wrists()).toEqual(before);
    }
    pose({ swing: 'load', load: 'right', swingP: 0.06 });
    transition(() => punch(jab, 0));
    punch(jab, jab.impact!);
    transition(() => pose({ swing: 'windup', charge: 1, swingP: 0 }));
  });

  it('lets a missed jab travel through and absorbs contact in the elbow', () => {
    const { left, punch } = hands();
    const impact = jab.impact!;
    punch(jab, impact);
    const z = left.position.z;
    const u = impact + 0.02 / jab.seconds;
    punch(jab, u);
    expect(left.position.z).toBeLessThan(z - 0.04);
    punch(jab, u, 0.02);
    expect(left.position.z).toBeGreaterThan(z);
  });
});
