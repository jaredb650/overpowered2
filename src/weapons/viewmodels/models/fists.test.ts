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
  return { left: gripL!, right: gripR!, pose, punch, a };
}

describe('bare-handed punches', () => {
  for (const [load, minDepth, lead] of [
    [null, 0.8, true], [null, 0.8, false], ['up', 0.88, false], ['left', 0.62, true], ['right', 0.62, false],
    ['overhead', 0.77, false], ['thrust', 0.6, false],
  ] as const) {
    const swing = load ? PUNCHES[load] : lead ? jab : MELEE.fists.chain[1]!;
    it(`${swing.move} leads with the shoulder, coasts through a miss and settles after the pullback`, () => {
      const { left, right, pose, punch, a } = hands();
      const wrist = lead ? left : right;
      const arm = lead ? a.left : a.right;
      const rest = wrist.position.clone();
      if (load) pose({ swing: 'load', load, swingP: 0.16 });
      const start = wrist.position.clone();
      const impact = swing.impact!;
      punch(swing, impact * 0.4);
      const lift = arm.shoulderLift;
      const early = wrist.position.distanceTo(start);
      const step = 0.0001;
      punch(swing, impact - step);
      const before = wrist.position.clone();
      punch(swing, impact);
      const contact = wrist.position.clone();
      expect(lift / arm.shoulderLift).toBeGreaterThan(0.6);
      expect(early / contact.distanceTo(start)).toBeLessThan(0.5);
      punch(swing, impact + step);
      const incoming = contact.clone().sub(before);
      const outgoing = wrist.position.clone().sub(contact);
      expect(incoming.length() / (step * swing.seconds)).toBeGreaterThan(4);
      expect(outgoing.distanceTo(incoming)).toBeLessThan(incoming.length() * 0.02);

      punch(swing, impact + (1 - impact) * 0.9);
      expect(wrist.position.z).toBeGreaterThan(rest.z + 0.005);
      expect(wrist.position.distanceTo(rest)).toBeLessThan(0.035);
      punch(swing, 1);
      expect(wrist.position.distanceTo(rest)).toBeLessThan(1e-6);
    });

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

  it.each(['up', 'left', 'right', 'overhead', 'thrust'] as const)(
    '%s swings from the edge through centre to the far side even on a body hit', load => {
      const { left, right, pose, punch, a } = hands();
      const swing = PUNCHES[load];
      const wrist = load === 'left' ? left : right;
      const arm = load === 'left' ? a.left : a.right;
      // View camera at 16:9 and 58 degrees vertical. Mirror the left hook for the same thresholds.
      const halfWidth = Math.tan(29 * Math.PI / 180) * 16 / 9;
      const x = () => (load === 'left' ? -1 : 1) * wrist.position.x / (-wrist.position.z * halfWidth);
      pose({ swing: 'load', load, swingP: 0.16 });
      expect(x()).toBeGreaterThan(0.8);
      punch(swing, swing.impact!, 0);
      expect(Math.abs(x())).toBeLessThan(0.15);
      expect(arm.alignForearm).toBeGreaterThan(0.8);
      if (load === 'left' || load === 'right') expect(arm.shoulderLift).toBeGreaterThan(0.45);
      const u = swing.impact! + (1 - swing.impact!) * 0.42;
      punch(swing, u, (u - swing.impact!) * swing.seconds);
      expect(x()).toBeLessThan(-0.69);
      punch(swing, 1);
      expect(arm.shoulderLift).toBe(0);
      expect(arm.alignForearm).toBe(0);
    },
  );

  it('brakes a hook on flesh and preserves travel already made before a late wall hit', () => {
    const { right, pose, punch } = hands();
    const swing = PUNCHES.right;
    pose({ swing: 'load', load: 'right', swingP: 0.16 });
    const u = swing.impact! + 0.02 / swing.seconds;
    punch(swing, u);
    const miss = right.position.clone();
    punch(swing, u, 0.02);
    expect(right.position.x).toBeGreaterThan(miss.x + 0.06);
    pose({ contactKind: 'hard', contact: 0 });
    expect(right.position.distanceTo(miss)).toBeLessThan(1e-6);
  });

  it('checks a hook against a hard surface and brings the elbow back with a guard cancel', () => {
    const { a, left, pose, punch } = hands();
    const swing = PUNCHES.left;
    pose({ swing: 'load', load: 'left', swingP: 0.16, contactKind: 'hard' });
    punch(swing, swing.impact!, 0);
    punch(swing, swing.impact! + 0.04 / swing.seconds, 0.04);
    expect(left.position.x).toBeLessThan(0);
    const lift = a.left.shoulderLift;
    pose({ swing: 'windup', charge: 1, swingP: 0 });
    expect(a.left.shoulderLift).toBe(lift);
    pose({ swingP: 1 });
    expect(a.left.shoulderLift).toBe(0);
  });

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
