import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doors } from '../../../campaign/doors';
import { CG } from '../../../core/contracts';
import { Kit } from '../../kit/kit';
import { NavGraph } from '../../nav';
import { MapSpec } from '../spec';
import { authorSumpDeep, SUMP_DEEP_STAGES } from './index';
import {
  COVER_LINES, GATES, PLAYER_SPAWNS, ROUTE, STALKER_MARKS, SUMP_DEEP_BOUNDS, SUMP_DEEP_HUB, SUMP_DEEP_LEVELS, SUMP_DEEP_PLACES, SUMP_DEEP_RACKS, TRIGGERS, type Vec3, yawTo,
} from './plan';

let rig: import('../outpost/proof').Rig;
let doors: Doors;
const spec = new MapSpec();
let nav: NavGraph;
const v = ([x, y, z]: Vec3, dy = 0) => new THREE.Vector3(x, y + dy, z);
const flush = () => (rig.ctx.physics as unknown as { flushQueries(): void }).flushQueries();

beforeAll(async () => {
  const paint = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 100 }) : () => {} });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {} }) });
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  const { rigOf } = await import('../outpost/proof');
  const game = await createHeadlessGame(() => {});
  Object.assign(game.ctx, { weapons: { occupy() {} }, enemies: {} });
  Object.assign(game.ctx.render, { scene: new THREE.Scene(), materials: { world: () => new THREE.MeshBasicMaterial() } });
  rig = rigOf(game);
  doors = new Doors(game.ctx);
  const kit = new Kit(game.ctx.physics);
  for (const stage of SUMP_DEEP_STAGES) stage.run(kit, spec);
  authorSumpDeep(kit, spec);
  game.ctx.physics.step(1 / 60);
  flush();
  nav = new NavGraph(game.ctx.physics);
  const b = SUMP_DEEP_BOUNDS;
  await nav.build(new THREE.Box3(new THREE.Vector3(b.x0, b.y0, b.z0), new THREE.Vector3(b.x1, b.y1, b.z1)),
    spec.jumpLinks, SUMP_DEEP_HUB, async () => {}, { mutual: true, levels: SUMP_DEEP_LEVELS });
  console.info('sump_deep', { triangles: kit.geo.triangles(), colliders: kit.colliders, lights: kit.lights.length });
}, 30000);

function walk(points: readonly Vec3[]): void {
  const { player, input } = rig;
  player.reset();
  player.teleport(v(points[0]!, 0.05), yawTo(points[0]!, points[1]!));
  input.simulate('forward', true);
  try {
    for (const p of points.slice(1)) {
      const pos = player.position, target = v(p);
      for (let i = 0; i < 340 && pos.distanceTo(target) > 0.85; i++) {
        player.yaw = yawTo([pos.x, pos.y, pos.z], p);
        rig.step();
      }
      expect(pos.distanceTo(target), 'walking to ' + p + ' stopped at ' + pos.toArray()).toBeLessThan(0.9);
    }
  } finally {
    input.simulate('forward', false);
  }
}

describe('Deep Lines traversal', () => {
  it('leaves a standing capsule and a floor at each ground mark', () => {
    const marks: Vec3[] = [
      ...PLAYER_SPAWNS.map(s => [s.x, s.y, s.z] as Vec3), ...STALKER_MARKS, ...Object.values(COVER_LINES).flatMap(c => [...c.slots]),
      ...Object.values(SUMP_DEEP_PLACES).map(p => p.at), ...Object.values(SUMP_DEEP_RACKS).map(p => p.at),
    ];
    for (const p of marks) {
      const floor = rig.ctx.physics.raycast(v(p, 1.6), new THREE.Vector3(0, -1, 0), 2.1, CG.World);
      expect.soft(floor?.point.y, 'floor at ' + p).toBeCloseTo(Math.floor(p[1]), 2);
      expect.soft(!!rig.ctx.physics.sweepCapsule(v(p, 0.94), 0.45, 0.38, new THREE.Vector3(0, 0.03, 0), CG.World), 'buried at ' + p).toBe(false);
    }
  });

  it('connects every ground spawn, the service line, the balcony and both kennels to the main deck', () => {
    nav.setTarget(SUMP_DEEP_HUB);
    nav.settle();
    const spawns = spec.spawns;
    if (!spawns) throw new Error('Missing Deep Lines spawn points');
    for (const p of [...spawns.filter(s => s.kind === 'ground').map(s => s.position),
      v([-68, 0, 40]), v([-4, 0, 33]), v([-57, 0, -15]), v([-42, 0, 0]), v([-99, -4, 6])]) {
      expect.soft(nav.trace(p).ok, 'path from ' + p.toArray()).toBe(true);
    }
  });

  it('allows late combat clears and either flank to advance the mission', () => {
    const contains = (id: keyof typeof TRIGGERS, at: Vec3) => {
      const t = TRIGGERS[id];
      return new THREE.Box3(v(t.min), v(t.max)).containsPoint(v(at));
    };
    expect(contains('flareSpill', [-14, 0, 33])).toBe(true);
    expect(contains('flareCrew', [25, 0, 21])).toBe(true);
    expect(contains('bridgeDeck', SUMP_DEEP_PLACES.howlerPost.at)).toBe(true);
    expect(contains('blackoutStart', [-47, 0, -33])).toBe(true);
    expect(contains('tallowEnd', [-57, 0, -33])).toBe(true);
    expect(contains('pressEnter', GATES.pressBlastDoor.at)).toBe(false);
    expect(contains('pressEnter', SUMP_DEEP_PLACES.pressDoorInside.at)).toBe(true);
  });

  it('keeps the Titan drop, its approaches and the service slit open to fire', () => {
    const clear = (a: Vec3, b: Vec3) => {
      const ray = v(b).sub(v(a)), distance = ray.length();
      expect(!!rig.ctx.physics.raycast(v(a), ray.normalize(), distance, CG.World), a + ' to ' + b).toBe(false);
    };
    const [x, y, z] = SUMP_DEEP_PLACES.titanDrop.at;
    for (const dx of [-2, 0, 2]) clear([x + dx, 13, z], [x + dx, y + 1, z]);
    for (const eye of [[-57, 1.6, -15], [-42, 1.6, 0], [-91, -2.4, 6]] as const) clear(eye, [x, y + 2.4, z]);
    clear([-4, 1.6, 33.5], [-4, 1.6, 40]);
  });

  it('seals all seven gates and retracts each leaf clear of the route', () => {
    for (const [id, gate] of Object.entries(GATES)) {
      const dir = new THREE.Vector3(-Math.sin(gate.yaw), 0, -Math.cos(gate.yaw));
      for (const open of [0, 1]) {
        doors.set(id, { ...gate, seconds: 1 }, open, 0, () => {});
        flush();
        for (const side of [-1, 0, 1]) {
          const start = v(gate.at, 0.95).addScaledVector(dir, -1.3)
            .addScaledVector(new THREE.Vector3(-dir.z, 0, dir.x), side * (gate.width / 2 - 0.65));
          expect(!!rig.ctx.physics.sweepCapsule(start, 0.45, 0.38, dir.clone().multiplyScalar(2.6), CG.World), id + ' open=' + open).toBe(!open);
        }
      }
    }
  });

  it('walks the service return, both valve loops and the elevated firing position', () => {
    walk([[-15, 0, 40], [-15, 0, 33.5], [9, 0, 33.5], [9, 0, 40]]);
    walk([[25, 0, 17], [38.3, 0, 17], [39, 0, 12], [39, 0, 0], [25, 0, 0],
      [11, 0, 0], [11, 0, -12], [11.7, 0, -17], [25, 0, -17]]);
    walk([[-42, -4, -13.4], [-42, 0, -6], [-42, 0, 6], [-42, -4, 13.5]]);
  });

  it('walks from the lift to the handoff through each section in order', () => {
    for (const [id, gate] of Object.entries(GATES)) doors.set(id, { ...gate, seconds: 1 }, 1, 0, () => {});
    flush();
    walk(ROUTE.flatMap(section => section.path));
    expect(new THREE.Box3(v(TRIGGERS.handoff.min), v(TRIGGERS.handoff.max)).containsPoint(rig.player.position)).toBe(true);
  });
});
