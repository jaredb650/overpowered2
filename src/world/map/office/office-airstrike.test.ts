/**
 * The bombing run on the real Office (docs/notes/progression.md, "The bombing run"): marked indoors, its bombs come down through
 * the roof and the floors over the mark and go off beside it, every one of them leaves a hole where it went through, and the
 * building stands.
 */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CG, type Ctx } from '../../../core/contracts';
import type { ExplosionSpec } from '../../../core/gameplay';
import { Airstrike } from '../../../progression/callins/airstrike';
import { GroundProbe } from '../../../progression/callins/ground';
import { Ordnance } from '../../../progression/callins/ordnance';
import type { StrikeKit } from '../../../progression/callins/shared';
import { AIRSTRIKE as A } from '../../../progression/data';
import { ModelMaterials } from '../../../progression/modelkit';
import type { Range } from '../../../weapons/testkit';

// The map is chosen when the modules load.
vi.hoisted(() => { vi.stubGlobal('location', { search: '?map=office' }); });

let r: Range;
let world: import('../../World').World;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const office = () => world.objects.destruction.getCluster('office')!;

beforeAll(async () => {
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  r = await (await import('../../../weapons/testkit')).makeRange();
  const { noop } = await import('../../../core/stubs');
  const scene = new THREE.Scene();
  Object.assign(r.ctx, {
    render: { camera: new THREE.PerspectiveCamera(), viewCamera: new THREE.PerspectiveCamera(), scene, materials: { patch: (m: THREE.Material) => m }, post: noop('post'), lights: noop('lights'), decals: noop('decals') },
  });
  world = new World(r.ctx);
  Object.assign(r.ctx, { world });
  await world.build();
  r.physics.step(1 / 60);
}, 180000);

beforeEach(() => {
  world.reset();
  r.physics.step(1 / 60);
  r.reset();
});

/** The floor under a spot, looking down from `y`. */
const floorAt = (x: number, y: number, z: number): THREE.Vector3 => {
  const hit = r.physics.raycast(V(x, y, z), V(0, -1, 0), 60, CG.World);
  return hit!.point.clone();
};
interface Blast { at: THREE.Vector3; radius: number }

function bomb(mark: THREE.Vector3): { small: Blast[]; big: Blast[]; holes: Blast[]; bigHoles: Blast[]; standing: number } {
  const blasts: Blast[] = [];
  const explode = r.combat.explode.bind(r.combat);
  r.combat.explode = (at: THREE.Vector3, spec: ExplosionSpec) => { if (spec.source === 'airstrike') blasts.push({ at: at.clone(), radius: spec.radius }); explode(at, spec); };
  const ctx = r.ctx as Ctx;
  const kit: StrikeKit = { ctx, probe: new GroundProbe(ctx), materials: new ModelMaterials(ctx), ordnance: new Ordnance(ctx, new ModelMaterials(ctx)), jet: new THREE.Group() };
  const strike = new Airstrike(kit, { point: mark.clone(), heading: V(1, 0, 0), seed: 11 });
  try {
    for (let i = 0, over = false; i < 60 * 24; i++) {
      if (!over) over = strike.update(1 / 60);
      kit.ordnance.update(1 / 60);
      r.run(1 / 60);
      world.objects.destruction.update(1 / 60);
      r.physics.step(1 / 60);
      if (over && i > 60 * 12 && office().frame!.idle) break;
    }
  } finally {
    strike.dispose();
    r.combat.explode = explode;
  }
  const of = (radius: number) => blasts.filter(b => b.radius === radius);
  const nodes = office().nodes, all = new Set(nodes.map(n => n.origId)), left = new Set(nodes.filter(n => n.state === 'intact').map(n => n.origId));
  return { small: of(A.bombRadius), big: of(A.finaleRadius), holes: of(A.bore.radius), bigHoles: of(A.bigBore.radius), standing: left.size / all.size };
}
/** Whether something of the building still closes the spot a bomb came through. */
const closed = (h: Blast) => {
  const hit = r.physics.raycast(h.at.clone().setY(h.at.y + 0.4), V(0, -1, 0), 1, CG.World, c => world.objects.destruction.nodeOf(c)?.state === 'intact');
  return !!hit;
};

describe('an airstrike marked inside the Office', () => {
  it.each([['the ground floor', 1.5], ['the top floor', 6]] as const)('on %s comes down through what is over it', (_, from) => {
    const mark = floorAt(10, from, 6);
    const over = r.physics.raycast(mark.clone().setY(mark.y + 0.5), V(0, 1, 0), 60, CG.World);
    expect(over).not.toBeNull();
    const seen = bomb(mark);
    // A few meet a parapet or something on a desk first.
    const there = (b: Blast) => Math.abs(b.at.y - mark.y) < 1.5;
    expect(seen.small).toHaveLength(A.bombs);
    expect(seen.small.filter(there).length).toBeGreaterThanOrEqual(A.bombs * 0.8);
    expect(seen.big).toHaveLength(1);
    expect(Math.hypot(seen.big[0]!.at.x - mark.x, seen.big[0]!.at.z - mark.z)).toBeLessThan(1);
    // Holes, and not bombs through a whole floor. The odd one still has the edge of a slab, or a stair, across it.
    expect(seen.holes.length).toBeGreaterThan(A.bombs * 0.8);
    expect(seen.holes.filter(closed).length).toBeLessThan(seen.holes.length * 0.12);
    expect(seen.standing).toBeGreaterThan(0.85);
    expect(office().frame!.toppled).toBeFalsy();
  }, 120000);
});
