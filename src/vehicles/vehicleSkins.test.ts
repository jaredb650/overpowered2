import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { DogfightWreckageSystem } from '../enemies/dogfight/wreckage';
import { Fleet } from '../enemies/vehicles/models';
import { ModelMaterials } from '../progression/modelkit';
import type { StructuralNodeSpec } from '../world/destruction';
import { dressParked } from '../world/map/halcyon/parked';

function checkPart(mesh: THREE.Mesh) {
  const g = mesh.geometry;
  const vertices = g.getAttribute('position');
  expect(vertices.count).toBeGreaterThan(36);
  expect(g.getAttribute('color').count).toBe(vertices.count);
  expect(vertices.array.every(Number.isFinite)).toBe(true);
  expect(g.getAttribute('normal').array.every(Number.isFinite)).toBe(true);
  expect(g.boundingBox!.getCenter(new THREE.Vector3()).length()).toBeLessThan(1e-5);
}

it.each(['raptor', 'hornet', 'harrier', 'lancer', 'warthog'] as const)(
  '%s separates along assembly boundaries and reuses its parts',
  (kind) => {
    const scene = new THREE.Scene();
    const ctx = { render: { scene } } as unknown as Ctx;
    const wrecks = new DogfightWreckageSystem(ctx, {} as never, { onBombHitCarrier: vi.fn() });
    const shatter = (speed: number) => wrecks.shatterJet(kind, new THREE.Vector3(0, 100, 0), new THREE.Vector3(0, 0, speed), 0, 0, 0);
    const part = (name: string) => scene.getObjectByName(kind + '-' + name) as THREE.Mesh;
    shatter(0);
    expect(scene.children).toHaveLength(7);
    for (const name of ['core', 'nose', 'tail', 'port', 'starboard', 'engineL', 'engineR']) checkPart(part(name));
    expect(part('nose').position.z).toBeGreaterThan(part('core').position.z);
    expect(part('tail').position.z).toBeLessThan(part('core').position.z);
    const wing = part('port');
    const x = wing.position.x;
    expect(x).toBeGreaterThan(0);
    expect(part('starboard').position.x).toBeCloseTo(-x);
    const disposed = vi.fn();
    wing.geometry.addEventListener('dispose', disposed);
    wrecks.update(0.1);
    expect(wing.position.x).toBeGreaterThan(x);
    expect(part('starboard').position.x).toBeLessThan(-x);
    wrecks.reset();
    expect(scene.children).toHaveLength(0);
    expect(disposed).not.toHaveBeenCalled();
    shatter(80);
    expect(part('port')).not.toBe(wing);
    expect(part('port').geometry).toBe(wing.geometry);
    if (kind === 'lancer') expect(part('port').position.x).toBeLessThan(x);
    wrecks.dispose();
    expect(disposed).toHaveBeenCalledOnce();
  },
);

it('detaches the utility rotor or the whole gunship tail, sharing the other helicopter debris', () => {
  const ctx = { render: { materials: { patch: (m: unknown) => m } } } as unknown as Ctx;
  const fleet = new Fleet(new ModelMaterials(ctx), new THREE.Scene());
  const gunship = fleet.airborneFragments();
  const utility = fleet.airborneFragments('utility');
  expect(gunship).toHaveLength(5);
  for (const piece of [...gunship, ...utility]) checkPart(piece);
  expect(utility.filter((m, i) => m.geometry !== gunship[i].geometry)).toHaveLength(1);
});

it('keeps parked wings intact and supplies independent vertex buffers after a map reset', () => {
  const wing: StructuralNodeSpec = {
    id: 'wings',
    kind: 'roof',
    half: [2.1, 0.22, 4.8],
    pos: [-0.6, 1.3, 0],
    mat: 'steelDark',
    hp: 130,
    tier: 0,
    anchored: false,
  };
  dressParked([wing], 'fighter');
  expect(wing.fractureGrid).toEqual([1, 1]);
  const g = wing.geometry!();
  expect(g.getAttribute('color')).toMatchObject({ itemSize: 4, normalized: true });
  expect(g.getAttribute('uv').count).toBe(g.getAttribute('position').count);
  expect(wing.geometry!().getAttribute('position').array).not.toBe(g.getAttribute('position').array);
});
