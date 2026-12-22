import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { DecalKind } from '../../../core/contracts';
import { createFx } from '../../../fx';
import { makeRange } from '../../../weapons/testkit';
import { Kit } from '../../kit/kit';
import { MapSpec } from '../spec';
import { Builder } from './build';
import { SKIN, T_IN, T_OUT } from './plan';

async function wall(axis: 'x' | 'z', outer = false) {
  const r = await makeRange();
  const spec = new MapSpec();
  spec.plan = { fills: [], walls: [], blocks: [], decks: [], gates: [], doors: [] };
  const b = new Builder(new Kit(r.physics), spec, true);
  b.wall({ axis, at: -6, from: -6, to: 6, y0: 0, y1: 4, holes: [], t: outer ? T_OUT : T_IN }, outer);
  r.physics.flushQueries();
  r.ctx.fx = createFx(r.ctx);
  const marks: { kind: DecalKind; at: Vector3; size: number }[] = [];
  r.ctx.render.decals.add = (kind, at, _normal, size) => marks.push({ kind, at: at.clone(), size });
  return { ...r, marks };
}

it('places angled entry and exit holes on both painted faces while the full padded wall stops weaker shots', async () => {
  const { combat, marks } = await wall('x');
  const from = new Vector3(-3, 1.6, 0);
  const dir = new Vector3(0.5, 0, -1).normalize();
  const shot = { source: 'awl', team: 'player', damage: 20 } as const;
  const stopped = combat.fireRay(from, dir, { ...shot, penetrate: 0.4 });
  expect(stopped.worldPoint.z).toBeCloseTo(-6 + T_IN / 2 + SKIN);
  expect(marks).toHaveLength(1);
  expect(marks[0]!.at.z).toBeCloseTo(-6 + T_IN / 2);
  expect(marks[0]!.at.x).toBeCloseTo(-T_IN / 4);
  combat.fireRay(from.setY(0.8), dir, { ...shot, penetrate: 0.6 });
  expect(marks.map(m => m.kind)).toEqual(['bullet', 'bullet', 'bullet']);
  expect(marks[1]!.at.z).toBeCloseTo(-6 + T_IN / 2);
  expect(marks[2]!.at.z).toBeCloseTo(-6 - T_IN / 2);
  expect(marks[2]!.at.x).toBeCloseTo(T_IN / 4);
  expect(marks[2]!.size).toBeGreaterThan(marks[1]!.size);
});

it('uses the visible material on each side of the Office shell for travelling rounds', async () => {
  const { combat, run, marks } = await wall('z', true);
  combat.spawnProjectile({ origin: new Vector3(-4, 1.6, 0), velocity: new Vector3(-80, 0, 0),
    kind: 'bullet', team: 'player', damage: 20, source: 'awl', penetrate: 1 });
  run(0.1);
  expect(marks.map(m => m.kind)).toEqual(['bullet', 'bulletMetal']);
  expect(marks[0]!.at.x).toBeCloseTo(-6 + T_OUT / 2);
  expect(marks[1]!.at.x).toBeCloseTo(-6 - T_OUT / 2);
});
