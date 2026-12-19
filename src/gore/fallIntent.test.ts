import { Quaternion, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as H } from '../characters/rig';
import { GRAVITY, Physics } from '../physics/Physics';
import { balanceTraits } from './balanceTraits';
import { FallIntent, HandIntent, impactTime, prepareRise } from './fallIntent';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const traits = balanceTraits({});
const rig = rigFor(archetypeById('trooper'));
let physics: Physics;

beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(v(0, -0.5), v(2, 0.5, 2), null, 'concrete');
  physics.addStaticBox(v(0, 0.5), v(2, 0.05, 2), null, 'concrete').setSensor(true);
  physics.addStaticBox(v(0, 1, 1), v(2, 1, 0.1), null, 'concrete');
  physics.flushQueries();
});
afterAll(() => physics.world.free());

describe('predictive protection', () => {
  it('reads the intercept along the arc, skipping sensors and a floor the body will overshoot', () => {
    const normal = v();
    const floor = impactTime(physics, v(0, 1), v(0, -2), GRAVITY, 0.1, normal);
    expect(floor).toBeCloseTo((Math.sqrt(4 - 1.8 * GRAVITY) - 2) / -GRAVITY, 1);
    expect(normal.y).toBeCloseTo(1);
    expect(impactTime(physics, v(1.95, 1), v(4, -2), GRAVITY, 0.1, normal)).toBe(Infinity);
    expect(impactTime(physics, v(0, 1), v(0, -2, 8), GRAVITY, 0.1, normal)).toBeCloseTo(0.1, 3);
    expect(normal.z).toBeCloseTo(-1);
    expect(impactTime(physics, v(0, 1), v(0, -2), GRAVITY * 0.5, 0.1, normal)).toBeGreaterThan(floor);
  });

  it('moves from protecting a wound to a split catch, then releases on a deflection', () => {
    const rag = { physics, gravity: 1, source: { rig } };
    const chest = { p: v(0, 1), v: v(0, 4), w: v(), q: new Quaternion(), com: v(), bone: H.chest };
    const head = { ...chest, bone: H.head, p: v(0, 0.65) };
    const fall = new FallIntent(), left = new HandIntent(), right = new HandIntent();
    let age = 0;
    function frame() {
      age += 1 / 60;
      fall.sample(rag, chest, head, age, 1 / 60, traits);
      left.select(fall, traits, 1, 1, false, 1, 0);
      right.select(fall, traits, -1, 1, false, 1, 0);
    }
    frame();
    expect(left.wound).toBe(1);
    expect(left.brace).toBe(0);
    chest.v.y = -6;
    chest.w.z = -10;
    frame();
    expect(left.wound).toBeGreaterThan(0);
    expect(left.brace).toBeGreaterThan(0);
    for (let i = 0; i < 9; i++) frame();
    expect(left.brace).toBeGreaterThan(right.brace);
    expect(right.cover).toBeGreaterThan(0.65);
    expect(left.cover).toBeLessThan(0.2);
    right.select(fall, traits, -1, 0, false, 1, 1);
    expect([right.brace, right.cover, right.wound]).toEqual([0, 0, 0]);
    left.select(fall, traits, 1, 1, true, 1, 0);
    expect(left.cover).toBeGreaterThan(0.35);
    chest.v.y = 4;
    for (let i = 0; i < 12; i++) frame();
    expect(left.wound).toBeGreaterThan(0.9);
    expect(right.cover).toBeLessThan(0.1);
  });

  it('prepares to post later when hurt and backs off during a roll or slide', () => {
    const ready = prepareRise(0.04, 0, 0, 0, traits);
    expect(ready).toBeGreaterThan(0.7);
    expect(prepareRise(0.04, 0, 0, 1, traits)).toBeLessThan(ready);
    expect(prepareRise(0.04, 0, 5, 0, traits)).toBe(0);
    expect(prepareRise(0.04, 2, 0, 0, traits)).toBe(0);
    expect(prepareRise(0.3, 0, 0, 0, traits)).toBe(0);
  });
});
