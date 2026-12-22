import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { noop } from '../../core/stubs';
import { WireShoulder } from '../../frame/shoulders/wire';
import { QUIVER_MODS, WARHEAD, type QuiverRound, type WarheadCode } from '../../weapons/quiverMods';
import { makeRange } from '../../weapons/testkit';
import type { AiWorld } from '../aiWorld';
import { VehicleSystem } from './index';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function quiver(warhead: WarheadCode): QuiverRound {
  return { warhead, motor: 0, mirv: 0, charge: 0, sam: false, micro: false,
    child: false, helix: 0, salvo: 0, salvoId: 0, share: 1, slot: 0, hops: 0, wire: false, plunge: false };
}

/** Real gunship, Rapier and projectile pipeline, frozen in flight facing +X. */
async function rangeWithChopper() {
  const range = await makeRange();
  const { ctx, physics } = range;
  const scene = new THREE.Scene();
  ctx.render = new Proxy(ctx.render, {
    get: (t, k) => k === 'scene' ? scene : k === 'materials' ? { patch: (m: THREE.Material) => m } : Reflect.get(t, k),
  });
  ctx.world = { bounds: new THREE.Box3(v(-100, 0, -100), v(100, 80, 100)) } as Ctx['world'];
  ctx.campaign = noop('campaign');
  ctx.hud = noop('hud');
  ctx.audio.startLoop = () => noop('loop');
  const fleet = new VehicleSystem({ ctx, enemies: ctx.enemies } as AiWorld);
  fleet.init();
  Object.assign(ctx.enemies, { vehicles: fleet });
  const heli = fleet.spawnChopper(v(0, 25, -25), [v(30, 25, -25)], null);
  physics.flushQueries();
  const world = (local: THREE.Vector3) => local.applyQuaternion(heli.quaternion).add(heli.position);
  const ray = (from: THREE.Vector3, dir: THREE.Vector3) => physics.raycast(world(from), dir.applyQuaternion(heli.quaternion), 18);
  return { ...range, fleet, heli, world, ray };
}

describe('attack helicopter impacts', () => {
  it.each([
    ['rocket', 2.92, -0.9, 1.08],
    ['shell', -1.76, -0.74, 1.08],
    ['rocket', 0.82, 1.55, 0],
  ] as const)('registers a %s at local (%s, %s, %s)', async (kind, x, y, z) => {
    const { combat, heli, world, run, record } = await rangeWithChopper();
    const hp = heli.health;
    combat.spawnProjectile({
      origin: world(v(x, y, z + 12)), velocity: v(0, 0, -100).applyQuaternion(heli.quaternion),
      kind, damage: 80, team: 'player', source: kind === 'rocket' ? 'rocket' : 'autocannon',
      explosion: { kind, damage: 50, radius: 2 },
    });
    run(0.25);
    expect(record.blasts).toHaveLength(1);
    expect(heli.health).toBeLessThanOrEqual(hp - 160);
  });

  it('leaves clear air under the turning blades, but keeps the hub and the wing solid', async () => {
    const { ray, fleet, world } = await rangeWithChopper();
    expect(ray(v(3, -8, 3), v(0, 1, 0))).toBeNull();
    expect(fleet.blast(world(v(3, 2.4, 3)), { kind: 'shell', radius: 1, damage: 80, team: 'player', source: 'autocannon' })).toBe(0);
    const hub = ray(v(0, 8, 0.3), v(0, -1, 0))!;
    expect(fleet.colliders.get(hub.collider!.handle)?.def.id).toBe('rotor');
    const wing = ray(v(2.3, 8, 0.8), v(0, -1, 0))!;
    expect(wing.distance).toBeGreaterThan(8);
    expect(fleet.colliders.get(wing.collider!.handle)?.def.id).toBe('body');
  });

  it('takes a hit at the tail rotor and stops blocking shots with the severed tail', async () => {
    const { ray, heli, fleet, physics } = await rangeWithChopper();
    const shot = () => ray(v(8, 2.5, -7.4), v(-1, 0, 0));
    const hit = shot();
    expect(hit).not.toBeNull();
    fleet.direct(hit!.collider, hit!.point, 60, 'rocket', 'rocket');
    expect(heli.hasTail).toBe(false);
    physics.flushQueries();
    expect(shot()).toBeNull();
    expect(ray(v(8, 1, -4), v(-1, 0, 0))).toBeNull();
  });

  it('shares tail damage across the boom and tailplane', async () => {
    const { ray, fleet, heli } = await rangeWithChopper();
    const boom = ray(v(8, 1, -4), v(-1, 0, 0))!;
    const plane = ray(v(1, 8, -5.6), v(0, -1, 0))!;
    fleet.direct(boom.collider, boom.point, 55, 'rocket', 'rocket');
    expect(heli.hasTail).toBe(true);
    fleet.direct(plane.collider, plane.point, 55, 'rocket', 'rocket');
    expect(heli.hasTail).toBe(false);
  });

  it('keeps a delayed charge live if its initial impact tears the tail off', async () => {
    const { combat, heli, world, run, record } = await rangeWithChopper();
    combat.spawnProjectile({
      origin: world(v(10, 2.5, -7.4)), velocity: v(-40, 0, 0).applyQuaternion(heli.quaternion),
      kind: 'rocket', damage: 110, source: 'quiver', team: 'player', quiver: quiver(WARHEAD.fuse),
      explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
    });
    run(0.4);
    expect(heli.hasTail).toBe(false);
    expect(record.blasts).toHaveLength(0);
    run(QUIVER_MODS.fuse.thrust);
    expect(record.blasts).toHaveLength(1);
  });

  it('lets the wire missile reach the broadside before detonating', async () => {
    const { ctx, fleet, heli, world } = await rangeWithChopper();
    const direct = vi.spyOn(fleet, 'direct').mockReturnValue(true);
    const explode = vi.spyOn(ctx.combat, 'explode').mockImplementation(() => {});
    const wire = new WireShoulder(ctx);
    wire.missile.live = true;
    wire.missile.pos.copy(world(v(10, 0, 0)));
    wire.missile.vel.set(-16, 0, 0).applyQuaternion(heli.quaternion);
    for (let i = 0; i < 45 && wire.missile.live; i++) wire.idleUpdate(1 / 60);
    expect(direct).toHaveBeenCalledOnce();
    expect(explode).toHaveBeenCalledOnce();
    expect(explode.mock.calls[0]![0].distanceTo(heli.center)).toBeLessThan(1.5);
  });

  it('measures Quiver flechette standoff from the broadside instead of the full half-length', async () => {
    const { combat, heli, world, run } = await rangeWithChopper();
    const fire = vi.spyOn(combat, 'fireRay');
    combat.spawnProjectile({
      origin: world(v(20, 0, -0.5)), velocity: v(-40, 0, 0).applyQuaternion(heli.quaternion),
      kind: 'rocket', damage: 110, source: 'quiver', team: 'player', target: heli, turnRate: 0.0001,
      quiver: quiver(WARHEAD.flechette),
      explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
    });
    run(0.5);
    expect(fire).toHaveBeenCalled();
    expect(heli.hullDistance(fire.mock.calls[0]![0])).toBeCloseTo(QUIVER_MODS.flechette.standoff, 1);
  });

  it.each(['frame_flak', 'frame_rotary_airburst'])('takes splash from %s near the hull', async source => {
    const { heli, fleet, world } = await rangeWithChopper();
    const hp = heli.health;
    fleet.blast(world(v(1.5, 0, 0)), { kind: 'shell', radius: 2.5, damage: 60, team: 'player', source });
    expect(heli.health).toBeLessThan(hp);
  });
});
