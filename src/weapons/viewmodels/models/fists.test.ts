import { Vector3 } from 'three';
import { FORE_LEN } from '../arms';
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
    [null, 0.8, true], ['up', 0.88, false], ['left', 0.62, true], ['right', 0.62, false],
    ['overhead', 0.77, false], ['thrust', 0.6, false],
  ] as const) {
    const swing = load ? PUNCHES[load] : jab;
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
      expect(wrist.position.z).toBeLessThan(rest.z);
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

    it(`${swing.move} keeps cheek cover as the striking shoulder and elbow come back`, () => {
      const { left, right, pose, punch, a } = hands();
      const side = lead ? -1 : 1;
      const cover = lead ? right : left;
      const shoulder = lead ? a.right : a.left;
      const arm = lead ? a.left : a.right;
      const restRoll = cover.rotation.z;
      if (load) pose({ swing: 'load', load, swingP: 0.16 });
      const impact = swing.impact!;
      punch(swing, impact);
      expect(shoulder.shoulderLift).toBeGreaterThan(0.04);
      expect(Math.abs(cover.rotation.z - restRoll)).toBeGreaterThan(0.35);
      expect(-side * cover.position.x).toBeGreaterThan(0.12);
      expect(cover.position.y).toBeGreaterThan(-0.1);
      for (const fraction of [0.12, 0.26, 0.4]) {
        punch(swing, impact + (1 - impact) * fraction);
        expect(Math.abs(cover.position.x / cover.position.z)).toBeLessThan(0.68);
      }
      punch(swing, impact + (1 - impact) * 0.8);
      expect(arm.shoulderLift).toBe(0);
      expect(arm.alignForearm).toBeGreaterThan(0);
      expect(shoulder.shoulderLift).toBeGreaterThan(0);
      punch(swing, 1);
      expect(shoulder.shoulderLift).toBe(0);
      expect(cover.rotation.z).toBeCloseTo(restRoll);
    });
    it.each(['miss', 'flesh', 'hard'] as const)(`${swing.move} returns smoothly on %s at 60 fps`, kind => {
      const { left, right, pose, punch, a } = hands();
      const wrist = lead ? left : right;
      if (load) pose({ swing: 'load', load, swingP: 0.16 });
      if (kind !== 'miss') a.contactKind = kind;
      // Measure the visible path at a 650 px focal length. A smooth 3D curve
      // can still lurch across the screen as the glove approaches the camera.
      const duration = (1 - swing.impact!) * swing.seconds;
      let previous: Vector3 | undefined;
      let velocity: Vector3 | undefined;
      for (let frame = 0; frame <= Math.ceil(duration * 60); frame++) {
        const elapsed = Math.min(frame / 60, duration);
        punch(swing, swing.impact! + elapsed / swing.seconds, kind === 'miss' ? -1 : elapsed);
        const point = wrist.position.clone().multiplyScalar(-650 / wrist.position.z);
        if (previous) {
          const step = point.clone().sub(previous);
          expect(step.length()).toBeLessThan(125);
          if (velocity) expect(step.distanceTo(velocity)).toBeLessThan(80);
          velocity = step;
        }
        previous = point;
      }
    });
  }

  it.each(['up', 'left', 'right', 'overhead', 'thrust'] as const)(
    '%s eases into a compact load and checks its travel across the target', load => {
      const { left, right, pose, punch, a } = hands();
      const swing = PUNCHES[load];
      const side = load === 'left' ? -1 : 1;
      const wrist = load === 'left' ? left : right;
      const arm = load === 'left' ? a.left : a.right;
      const rest = wrist.position.clone();
      pose({ swing: 'load', load, swingP: 0.055 });
      const partial = wrist.position.clone();
      pose({ swingP: 0.16 });
      expect(side * (wrist.position.x - rest.x)).toBeGreaterThan(0.03);
      expect(partial.distanceTo(rest)).toBeLessThan(wrist.position.distanceTo(rest));
      expect(partial.distanceTo(wrist.position) + partial.distanceTo(rest)).toBeCloseTo(wrist.position.distanceTo(rest));
      for (const hand of [left, right]) {
        expect(Math.abs(hand.position.x / hand.position.z)).toBeLessThan(0.7);
        expect(hand.position.y).toBeGreaterThan(-0.18);
      }
      punch(swing, swing.impact!, 0);
      expect(arm.alignForearm).toBeGreaterThan(0.8);
      if (load === 'left' || load === 'right') expect(arm.shoulderLift).toBeGreaterThan(0.45);
      let farthest = 0;
      for (let i = 1; i <= 50; i++) {
        const elapsed = (1 - swing.impact!) * i / 100;
        punch(swing, swing.impact! + elapsed, elapsed * swing.seconds);
        farthest = Math.max(farthest, side * wrist.position.x / wrist.position.z);
      }
      expect(farthest).toBeGreaterThan(0.1);
      expect(farthest).toBeLessThan(0.36);
      punch(swing, 1);
      expect(arm.shoulderLift).toBe(0);
      expect(arm.alignForearm).toBe(0);
    },
  );

  it.each(['up', 'left', 'right', 'overhead', 'thrust'] as const)(
    '%s winds the shoulders apart, folds on flesh and drives back in', load => {
      const { left, right, pose, punch, a } = hands();
      const swing = PUNCHES[load];
      const [wrist, cover] = load === 'left' ? [left, right] : [right, left];
      const arm = load === 'left' ? a.left : a.right;
      pose({ swing: 'load', load, swingP: 0.16, contactKind: 'flesh' });
      expect(wrist.position.z - cover.position.z).toBeGreaterThan(0.04);
      punch(swing, swing.impact! * 0.4);
      const lift = arm.shoulderLift;
      punch(swing, swing.impact!, 0);
      expect(lift).toBeGreaterThan(0.85 * arm.shoulderLift);
      const depth = wrist.position.z;
      const alignment = arm.alignForearm;
      punch(swing, swing.impact! + 0.028 / swing.seconds, 0.028);
      expect(wrist.position.z - depth).toBeGreaterThan(0.09);
      expect(arm.alignForearm).toBeLessThan(0.85 * alignment);
      const folded = wrist.position.z;
      punch(swing, swing.impact! + 0.07 / swing.seconds, 0.07);
      expect(wrist.position.z).toBeLessThan(folded - 0.055);
    },
  );

  it('drives the jab straight out of guard without a backwards twitch', () => {
    const { left, punch } = hands();
    let last = left.position.x / -left.position.z;
    for (let frame = 1; frame <= 16; frame++) {
      punch(jab, jab.impact! * frame / 16);
      const x = left.position.x / -left.position.z;
      expect(x).toBeGreaterThan(last);
      last = x;
    }
  });

  it('keeps the cross straight, swings the hook outside and scoops the uppercut underneath', () => {
    const mid = (load: 'up' | 'right' | 'thrust') => {
      const { right, pose, punch } = hands();
      pose({ swing: 'load', load, swingP: 0.16 });
      punch(PUNCHES[load], PUNCHES[load].impact! * 0.65);
      return right.position;
    };
    const cross = mid('up');
    const hook = mid('right');
    const uppercut = mid('thrust');
    expect(hook.x).toBeGreaterThan(cross.x + 0.1);
    expect(cross.z).toBeLessThan(hook.z - 0.05);
    expect(uppercut.y).toBeLessThan(cross.y - 0.1);
    expect(uppercut.x).toBeLessThan(cross.x);
  });

  it('arcs the rear knuckles down and in with a straight wrist and the elbow below the glove', () => {
    const { right, pose, punch, a } = hands();
    const swing = PUNCHES.overhead;
    pose({ swing: 'load', load: 'overhead', swingP: 0.16 });
    const load = right.position.clone();
    punch(swing, swing.impact! * 0.57);
    expect(right.position.y).toBeGreaterThan(load.y + 0.1);
    expect(right.position.x).toBeGreaterThan(0.18);
    let previous = right.position.clone();
    for (const t of [0.82, 0.88, 0.94, 1]) {
      punch(swing, swing.impact! * t);
      // At full alignment Arm.solve puts the elbow directly behind the hand along local +Z.
      expect(a.right.alignForearm).toBeCloseTo(1);
      const axis = new Vector3(0, 0, -1).applyQuaternion(right.quaternion);
      const elbow = right.position.clone().addScaledVector(axis, -FORE_LEN);
      expect(elbow.y / -elbow.z).toBeLessThan(right.position.y / -right.position.z);
      expect(right.position.x).toBeLessThan(previous.x);
      expect(right.position.y).toBeLessThan(previous.y);
      previous = right.position.clone();
    }
    const knuckles = new Vector3(0, 0, -0.09).applyQuaternion(right.quaternion).add(right.position);
    expect(Math.hypot(knuckles.x, knuckles.y)).toBeLessThan(0.025);
  });

  it.each(['miss', 'body'] as const)('checks the overhand just across centre and keeps the lead glove in guard on a %s', kind => {
    const { left, right, pose, punch } = hands();
    const swing = PUNCHES.overhead;
    pose({ swing: 'load', load: 'overhead', swingP: 0.16 });
    let lowest = 0;
    let farthestLeft = 0;
    for (let i = 0; i <= 50; i++) {
      const elapsed = (1 - swing.impact!) * i / 100;
      punch(swing, swing.impact! + elapsed, kind === 'miss' ? -1 : elapsed * swing.seconds);
      lowest = Math.min(lowest, right.position.y);
      farthestLeft = Math.min(farthestLeft, right.position.x / -right.position.z);
      expect(left.position.x / -left.position.z).toBeGreaterThan(-0.65);
      expect(left.position.y).toBeGreaterThan(-0.12);
    }
    expect(lowest).toBeLessThan(-0.09);
    expect(lowest).toBeGreaterThan(-0.16);
    expect(farthestLeft).toBeLessThan(-0.14);
    expect(farthestLeft).toBeGreaterThan(-0.3);
  });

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
