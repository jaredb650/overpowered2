import { PerspectiveCamera, Quaternion, Scene, Vector3, type InstancedBufferAttribute } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { BloodField } from './blood';
import { OrganInertia, deformOrgan } from './organInertia';
import { OrganContacts, extent } from './organPressure';
import { buildOrgans } from './organs';
import { RopeField, RopeTuning as T, type Rope } from './rope';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const worlds: Physics[] = [];

afterEach(() => {
  for (const p of worlds) p.world.free();
  worlds.length = 0;
  vi.restoreAllMocks();
});

function pieces(count: number) {
  const g = buildOrgans().get('heart')!;
  g.computeBoundingBox();
  const all = Array.from({ length: count }, (_, i) => ({
    p: v(i * 0.35, 0.081), q: new Quaternion(), v: v(), size: 0.12, bulk: 0.088,
    hx: 0.077, hy: 0.089, hz: 0.07, sag: 0, wob: 0, restedAt: 1, inertia: undefined as OrganInertia | undefined,
  }));
  OrganInertia.bind('heart', g, all);
  for (const c of all) c.inertia!.reset(c.q);
  const seat = g.getAttribute('aOrganSeat') as InstancedBufferAttribute;
  const side = g.getAttribute('aOrganSide') as InstancedBufferAttribute;
  return { g, all, seat, side };
}

async function stage() {
  const physics = await Physics.create();
  worlds.push(physics);
  const scene = new Scene(), camera = new PerspectiveCamera();
  const ctx = makeCtx({ physics, render: { scene, camera } as unknown as Ctx['render'] });
  const contacts = new OrganContacts(ctx);
  return { physics, camera, ctx, contacts };
}

describe('organ contact planes on pooled meshes', () => {
  it('keeps a tilted supporting face and a second pressure from the actual neighbouring piece', async () => {
    const { all, seat, side } = pieces(2);
    const { physics, contacts } = await stage();
    const q = new Quaternion().setFromAxisAngle(v(0, 0, 1), 0.42);
    const up = v(0, 1).applyQuaternion(q), along = v(1).applyQuaternion(q);
    const floor = physics.addStaticBox(up.clone().multiplyScalar(-0.08), v(3, 0.08, 3), q, 'metal');
    physics.flushQueries();
    const a = all[0]!, b = all[1]!;
    a.p.copy(up).multiplyScalar(0.078);
    b.p.copy(a.p).addScaledVector(along, 0.116);
    a.q.copy(q);
    b.q.copy(q);
    a.sag = 1;
    contacts.update(all, 0.2);
    expect(v().fromBufferAttribute(seat, 0).dot(up)).toBeCloseTo(1, 6);
    expect(seat.getW(0)).toBeCloseTo(0.078 - 0.2 * up.y * a.bulk * 0.5, 5);
    expect(v().fromBufferAttribute(side, 0).dot(along)).toBeCloseTo(-1, 6);
    expect(v().fromBufferAttribute(side, 1).dot(along)).toBeCloseTo(1, 6);
    const version = [seat.version, side.version];
    contacts.update(all, 0.2);
    expect([seat.version, side.version]).toEqual(version);
    b.inertia!.reset(q);
    expect(v().fromBufferAttribute(side, 1).lengthSq() + seat.getW(1)).toBe(0);
    physics.world.removeCollider(floor, false);
    b.p.x += 0.4;
    contacts.update(all, 0.2);
    expect([...side.array, ...seat.array].every(x => x === 0)).toBe(true);
  });

  it('bounds queries, rolls the budget forward and drops stale or distant support', async () => {
    const { all, seat } = pieces(10);
    const { camera, physics, contacts } = await stage();
    physics.addStaticBox(v(0, -1), v(6, 1, 6), null, 'metal');
    physics.flushQueries();
    const scan = vi.spyOn(physics.world, 'collidersWithAabbIntersectingAabb');
    for (const c of all) c.restedAt = -1;
    contacts.update(all, 0.2);
    expect(scan).toHaveBeenCalledTimes(4);
    all[3]!.p.y -= 0.004;
    contacts.update(all, 0.2);
    expect(seat.getW(3)).toBeCloseTo(0.077);
    contacts.update(all, 0.2);
    expect(scan).toHaveBeenCalledTimes(12);
    for (const [i, c] of all.entries()) expect(seat.getW(i)).toBeCloseTo(c.p.y);
    all[0]!.p.y = 1.2;
    contacts.update(all, 0.2);
    expect(seat.getW(0)).toBe(0);
    camera.position.set(0, 0, 32);
    contacts.update(all, 0.2);
    expect(scan).toHaveBeenCalledTimes(16);
    expect([...seat.array].every(x => x === 0)).toBe(true);
  });

  it('lets a low strand press a supported organ and ride over its moving silhouette', async () => {
    const { ctx, physics, contacts } = await stage();
    physics.addStaticBox(v(0, -1), v(6, 1, 6), null, 'metal');
    physics.flushQueries();
    const { all, seat, side } = pieces(1);
    const field = new RopeField(ctx, { spray: vi.fn(), burst: vi.fn() } as unknown as BloodField, all);
    field.spill(v(0, 0.16), v());
    const r = (field as unknown as { ropes: Rope[] }).ropes[0]!;
    for (let i = 0; i < 11; i++) v(0, 0.16, (i - 5) * T.segment).toArray(r.x, 3 * i);
    r.px.set(r.x);
    for (let i = 0; i < 3; i++) {
      ctx.time.elapsed += 1 / 60;
      field.update(1 / 60);
      contacts.update(all, 0.2);
      if (i === 0) {
        expect(seat.getY(0)).toBe(1);
        expect(side.getY(0)).toBeLessThan(-0.96);
      }
    }
    const c = all[0]!;
    expect(r.x[16]! - c.p.y).toBeGreaterThan(extent(c, v(0, 1)) + 0.6 * T.radius);
    c.p.x = 2;
    field.update(1 / 60);
    contacts.update(all, 0.2);
    expect(side.getW(0)).toBe(0);
    expect(seat.getY(0)).toBe(1);
  });

  it('preserves the original vertex program and attributes behind each detail switch', () => {
    const prior = [Gore6.organs, DevFlags.underSkin, DevFlags.insideCap] as const;
    try {
      const shader = () => deformOrgan('#include <common>\n#include <defaultnormal_vertex>\n#include <begin_vertex>');
      expect(shader()).toContain('organSeat(offset');
      for (const mode of ['individual', 'skin', 'inside']) {
        Gore6.organs = mode !== 'individual';
        DevFlags.underSkin = mode !== 'skin';
        DevFlags.insideCap = mode === 'inside' ? 0 : prior[2];
        expect(shader()).not.toContain('aOrganSeat');
        expect(pieces(1).side).toBeUndefined();
      }
    } finally {
      [Gore6.organs, DevFlags.underSkin, DevFlags.insideCap] = prior;
    }
  });
});
