import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { AiWorld } from '../../aiWorld';
import { Enemy } from '../../Enemy';
import { ENEMIES } from '../../data';
import { Route } from '../routes';
import { enlist, Soldier } from '../soldier';
import { freshTactics } from './tactics';
import { formationBehaviour } from './tac/move';
import { FORM } from './tac/numbers';
import type { Tac } from './tac/tac';
import { DeathSpots } from './tac/geometry';

let lastTac: Tac;

/** An Elite told to walk somewhere with a building in the way: no straight walk, and a route only a long search finds. */
function setup(needs: number) {
  const e = new Enemy();
  e.uid = 4;
  e.id = 'elite_gunner';
  e.def = ENEMIES.elite_gunner;
  e.alive = true;
  e.health = e.maxHealth = e.def.hp;
  e.char = { anim: { setPosture: () => {} } } as unknown as Enemy['char'];
  const s = new Soldier();
  s.e = e;
  enlist(e, s);
  const t = freshTactics();
  Object.assign(s, { elite: { id: 'elite_gunner', tactics: t }, weapon: 'primary', squad: { outpost: { w: { now: 10 } } } });
  t.kind = 'shelter';
  t.hasGoal = true;
  t.goal.set(60, 0, 40);
  const budgets: number[] = [];
  const tac = {
    deaths: new DeathSpots(1, 1),
    stats: { detours: 0, deadlocks: 0 },
    clearWalk: () => false,
    snap: () => true,
    o: {
      takeRoute: () => true,
      intel: { exposed: () => false },
      routes: {
        find: (_from: THREE.Vector3, to: THREE.Vector3, out: Route, _avoid: unknown, budget: number) => {
          budgets.push(budget);
          out.clear();
          if (budget < needs) return false;
          out.push(0, 0, 8);
          out.push(to.x, to.y, to.z);
          return true;
        },
      },
    },
  } as unknown as Tac;
  lastTac = tac;
  const w = { now: 10, player: { position: new THREE.Vector3(200, 0, 0) }, ctx: { world: { nav: { groundHeight: () => 0, nearest: () => true } } } } as unknown as AiWorld;
  const walk = formationBehaviour(tac);
  walk.enter?.(e, w);
  return { e, s, t, w, walk, budgets };
}

describe('an Elite walking a long way round', () => {
  it('looks for the long way when the short search finds none, instead of walking into the wall', () => {
    const { e, t, w, walk, budgets } = setup(60000);
    walk.frame!(e, w, 0.016);
    expect(budgets).toContain(FORM.longBudget);
    expect(t.noRoute).toBe(false);
    expect([e.moveTarget.x, e.moveTarget.z]).toEqual([0, 8]);
  });

  it('keeps walking the long way while a fresh search finds nothing', () => {
    const { e, t, w, walk, budgets } = setup(60000);
    walk.frame!(e, w, 0.016);
    const first = budgets.length;
    // The goal moves and nothing can be found any more: he does not drop the route and walk into the wall.
    t.goal.set(61, 0, 45);
    (lastTac.o.routes as { find: unknown }).find = () => false;
    (w as { now: number }).now = 10 + FORM.longKeep + 0.1;
    walk.frame!(e, w, 0.016);
    expect(budgets.length).toBe(first);
    expect(t.noRoute).toBe(false);
    expect([e.moveTarget.x, e.moveTarget.z]).toEqual([0, 8]);
  });

  it('makes one long search a second between them all', () => {
    const { e, w, walk, budgets } = setup(1e9);
    for (let i = 0; i < 30; i++) {
      (w as { now: number }).now = 10 + i * 0.1;
      walk.frame!(e, w, 0.1);
    }
    // 2.9 s of a man stuck: his stall watch asks again and again, the long search answers once a second at most.
    const long = budgets.filter(b => b === FORM.longBudget).length;
    expect(long).toBeGreaterThan(0);
    expect(long).toBeLessThanOrEqual(3);
  });
});
