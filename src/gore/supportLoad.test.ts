import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Counterstep } from '../characters/animation/counterstep';
import { Footing } from '../characters/animation/footing';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as H } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { BodyFilter, Rag } from './rag';
import { FootLoad } from './supportLoad';
import { TestDummy } from './testDummy';

describe('load during a corrective step', () => {
  it.each([30, 60, 120])('moves support off a missing tread at %i Hz', async hz => {
    const p = await Physics.create();
    const half = new Vector3(1, 0.1, 2);
    const left = p.addStaticBox(new Vector3(1.01, -0.1, 0), half, null, 'concrete');
    const right = p.addStaticBox(new Vector3(-1.01, -0.1, 0), half, null, 'concrete');
    const c = new TestDummy(rigFor(archetypeById('trooper')));
    const rag = new Rag(p, c, {
      chainRoot: 0,
      mask: new Uint8Array(c.bones.length).fill(1),
      seeds: null,
      ...BodyFilter,
      restitution: 0,
      friction: 0.7,
      muscles: true,
    });
    const dt = 1 / hz;
    // Hold the waist at a constant height, as the standing drive does.
    const hips = rag.partFor(H.hips).body;
    hips.lockTranslations(true, true);
    hips.lockRotations(true, true);
    rag.living(true);
    const load = new FootLoad();
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * hz; i++) {
        rag.preStep(dt);
        p.step(dt);
        rag.drive();
        rag.measure(dt, 0.05, 0.1);
        load.sample(rag, 0, 0, dt);
      }
    };
    try {
      run(0.2);
      expect(load.L.force).toBeGreaterThan(0);
      expect(load.R.force).toBeGreaterThan(0);
      expect(Math.abs(load.dx)).toBeLessThan(0.02);
      p.world.removeCollider(left, true);
      run(0.1);
      expect(load.L.force).toBe(0);
      expect(load.R.force).toBeGreaterThan(0);
      expect(load.left).toBe(0);
      expect(load.dx).toBeLessThan(-0.035);
      // A non-solid contact must provide no support.
      right.setSensor(true);
      run(0.14);
      expect(load.R.force).toBe(0);
      expect(load.confidence).toBeLessThan(0.02);
      expect(Math.abs(load.dx)).toBeLessThan(0.005);
    } finally {
      rag.destroy();
      p.world.free();
    }
  });

  it('waits over the rear knee for a real plant, including when the front foot lands late', () => {
    for (const side of [1, -1]) {
      const c = new Counterstep();
      c.begin(side);
      for (let i = 0; i < 20; i++) {
        c.supported = -1;
        if (i === 8) c.hit(-side, 0.1, 0.8);
        c.step(1 / 60, i > 9);
        expect(c.ready).toBe(false);
      }
      expect(c.shift * side).toBeLessThan(-0.01);
      expect(c.sink).toBeGreaterThan(0.02);
      c.supported = 1;
      c.step(1 / 60, true);
      expect(c.ready).toBe(false);
      c.supported = 1;
      c.step(1 / 60, true);
      expect(c.ready).toBe(true);
    }
  });

  it('steps back onto a real tread, never onto a toe-width sliver or over the other boot', () => {
    for (const side of [1, -1]) {
      const c = new Counterstep();
      c.begin(side);
      const target = { x: 0.11 * side, z: 0 };
      const rear = { x: -0.11 * side, z: 0 };
      const floor = (x: number) => (x * side < 0.025 ? 0.64 : 0);
      const h = c.replant(target, rear, 1.85, 0, 0.64, floor);
      expect(h).toBeCloseTo(0.64);
      expect((target.x - rear.x) * side).toBeGreaterThan(0);
      expect(target.x * side + 0.05).toBeLessThan(0.025);
      expect(Math.hypot(target.x - rear.x, target.z - rear.z)).toBeGreaterThan(0.2);
      expect(c.used).toBe(true);
      c.begin(side);
      const blocked = { x: 0.11 * side, z: 0 };
      expect(c.replant(blocked, rear, 1.85, 0, 0.64, (_x, _y, z) => (Math.abs(z) < 0.03 ? 0.64 : NaN))).toBeNaN();
      expect(blocked).toEqual({ x: 0.11 * side, z: 0 });
    }
  });

  it('compresses the knee under load even when the predicted weight is on the other foot', () => {
    const foot = new Footing();
    foot.hit(0.75, 0.75, 0.4);
    for (let i = 0; i < 9; i++) {
      foot.weight(0.05, 0, 0, 1, 1);
      foot.step(1 / 60, undefined, true, true, 1);
    }
    expect(foot.bendL).toBeGreaterThan(4 * foot.bendR);
    for (let i = 0; i < 13; i++) {
      foot.weight(0.05);
      foot.step(1 / 60, undefined, true, true, 1);
    }
    expect(foot.bendR).toBeGreaterThan(3 * foot.bendL);
  });
});
