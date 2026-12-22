/** Nobody turns up on top of a player who has outrun the script (`Mission.berth`), and the missions that do not ask for it are left alone. */
import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { ENEMIES } from '../enemies/data';
import { Enemy } from '../enemies/Enemy';
import { GameHost } from './host';
import type { CampaignHud } from './hud';
import { OUTPOST } from './missions/outpost';
import { MissionRunner } from './runner';
import { FakeHost } from './testkit';
import type { SquadOrder } from './types';

let body: Enemy;

function arrive(berth: number | undefined, at: [number, number, number], orders?: SquadOrder['orders'], reach?: (from: Vector3) => boolean): Vector3 {
  const fake = new FakeHost(), feet = new Vector3();
  let spot = new Vector3();
  const ctx = {
    hud: { follow: () => () => {} }, events: fake.bus, time: { elapsed: 0, realDt: 0 },
    // Looking north. A wall nowhere, so everything south of the player is what they cannot see.
    player: { position: feet, eye: new Vector3(0, 1.6, 0), forward: new Vector3(0, 0, -1) }, physics: { raycast: () => null },
    world: { nav: { nearest: (p: Vector3, _r: number, out: Vector3) => p.y < 7 && !!out.copy(p), groundHeight: () => 0, pathDistance: (p: Vector3) => p.distanceTo(feet) } },
    enemies: { alive: [], outpost: reach ? { hostile: 0, formSquad: () => {}, routes: { find: reach } } : null,
      spawn: (_id: string, p: Vector3) => { spot = p.clone(); body = new Enemy(); body.def = ENEMIES.husk; return body; } },
  } as unknown as Ctx;
  const host = new GameHost(ctx, {} as CampaignHud);
  host.runner = new MissionRunner({ ...OUTPOST, berth }, fake);
  host.squad({ do: 'squad', tag: 'x', men: ['husk'], at: 'lz', orders }, { at });
  Reflect.get(host, 'spawnNext').call(host, 1);
  return spot;
}

it('turns up clear of the player and out of their sight', () => {
  const at = arrive(10, [1, 0, -2]);
  expect(at.length()).toBeGreaterThan(10);
  expect(at.z).toBeGreaterThan(-6);
});

it('keeps to the player\'s side of a shut door', () => {
  // A door shut across x = 3: the script\'s place and everything past it is out of reach.
  const at = arrive(10, [6, 0, 6], undefined, from => from.x < 3);
  expect(at.x).toBeLessThan(3);
  expect(at.length()).toBeGreaterThan(10);
});

it('drops a man off a perch, rather than leave him stood in the pipe over the player', () => {
  expect(arrive(10, [0, 7.2, -2], 'ambush').y).toBeCloseTo(5.2);
  expect(body.airborne).toBe(true);
  arrive(10, [0, 6, -2], 'ambush');
  expect(body.airborne).toBe(false);
});

it('stays where the script says when that is far enough, on another floor, an ambush, or not asked about', () => {
  expect(arrive(10, [0, 0, -20]).toArray()).toEqual([0, 0, -20]);
  expect(arrive(10, [0, 6, -2]).toArray()).toEqual([0, 6, -2]);
  expect(arrive(10, [1, 0, -2], 'ambush').toArray()).toEqual([1, 0, -2]);
  expect(arrive(undefined, [1, 0, -2]).toArray()).toEqual([1, 0, -2]);
});
