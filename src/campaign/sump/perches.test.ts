/** The Lurkers over the bridge and the Tallow Line come down off their pipes: on the real Deep map, with its real floor graph. */
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { ENEMIES } from '../../enemies/data';
import { Enemy } from '../../enemies/Enemy';
import { Kit } from '../../world/kit/kit';
import { NavGraph } from '../../world/nav';
import { MapSpec } from '../../world/map/spec';
import { authorSumpDeep, SUMP_DEEP_ANCHORS, SUMP_DEEP_BOUNDS, SUMP_DEEP_HUB, SUMP_DEEP_LEVELS, SUMP_DEEP_STAGES } from '../../world/map/sumpDeep';
import { GameHost } from '../host';
import type { CampaignHud } from '../hud';
import { MissionRunner } from '../runner';
import { FakeHost } from '../testkit';
import { SUMP_ANCHORS } from './ids';
import { sumpDeepMission } from './missions/deep';

it('drops every one of them clear of the pipe he hung on', async () => {
  const paint = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 100 }) : () => undefined, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { createHeadlessGame } = await import('../../player/testkit/headless');
  const spec = new MapSpec();
  const game = await createHeadlessGame(physics => {
    const kit = new Kit(physics);
    for (const stage of SUMP_DEEP_STAGES) stage.run(kit, spec);
    authorSumpDeep(kit, spec);
  });
  const nav = new NavGraph(game.ctx.physics), b = SUMP_DEEP_BOUNDS;
  await nav.build(new THREE.Box3(new THREE.Vector3(b.x0, b.y0, b.z0), new THREE.Vector3(b.x1, b.y1, b.z1)), spec.jumpLinks,
    SUMP_DEEP_HUB, async () => {}, { mutual: true, levels: SUMP_DEEP_LEVELS });
  const fake = new FakeHost(), bodies: Enemy[] = [];
  const host = new GameHost({
    hud: { follow: () => () => {} }, events: fake.bus, time: { elapsed: 0, realDt: 0 }, physics: game.ctx.physics, world: { nav },
    player: { position: new THREE.Vector3(0, 0, 60), eye: new THREE.Vector3(0, 1.6, 60), forward: new THREE.Vector3(0, 0, 1) },
    enemies: { alive: [], outpost: null, spawn: (_id: string, p: THREE.Vector3) => {
      const e = new Enemy();
      e.def = ENEMIES.lurker;
      e.position.copy(p);
      bodies.push(e);
      return e;
    } },
  } as never, {} as CampaignHud);
  host.runner = new MissionRunner(sumpDeepMission, fake);
  for (const id of SUMP_ANCHORS.deep.lurkerPerches) {
    const mark = SUMP_DEEP_ANCHORS[id].at;
    host.squad({ do: 'squad', tag: id, men: ['lurker', 'lurker'], at: id }, { at: [mark[0], mark[1], mark[2]] });
    for (let i = 0; i < 2; i++) {
      Reflect.get(host, 'spawnNext').call(host, 1);
      const e = bodies.at(-1)!, p = e.position;
      const down = game.ctx.physics.raycast(p, new THREE.Vector3(0, -1, 0), 30);
      const up = game.ctx.physics.raycast(p, new THREE.Vector3(0, 1, 0), 1.3);
      expect([id, i, e.airborne, p.y < mark[1] - 1.5 || p.y < 1, !!down && p.y - down.distance < 1, up?.distance ?? 'open']).toEqual([id, i, p.y > 1, true, true, 'open']);
    }
  }
}, 60_000);
