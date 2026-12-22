import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { WoundKind } from '../characters/anatomy/wounds';
import { HumanoidBone as B, humanoidRig } from '../characters/rig';
import type { Ctx, DamageInfo, WoundHit } from '../core/contracts';
import { WEAPONS } from '../weapons/data';
import { makeRange } from '../weapons/testkit';
import { nextCapsuleHit } from './raycast';
import { raySkin, registerImpactPlate } from './surface';
import { TestDummy } from './testDummy';
import { wearScaleOf, WoundPlanner } from './wounds';

const dir = new THREE.Vector3(0, 0, -1);

/** Move the actual skinned forearm across the ray, well clear of the trunk and elbow. */
function setup(x = 0.014, armZ = 0.32) {
  const body = new TestDummy(humanoidRig('track'));
  body.mesh.skeleton.calculateInverses();
  const origin = new THREE.Vector3(x, 1.355, 2);
  const forearm = body.bones[B.foreArmL]!;
  forearm.position.copy(forearm.parent!.worldToLocal(new THREE.Vector3(x - 0.04, origin.y + 0.125, armZ)));
  body.root.updateMatrixWorld(true);
  const hits: WoundHit[] = [];
  body.wound = h => hits.push({ ...h, point: h.point.clone(), dir: h.dir.clone() });
  const pelletExit = vi.fn(), play = vi.fn(), fracture = vi.fn();
  const ctx = { bulletCam: { pelletExit }, audio: { play }, fx: { bloodHit() {} } } as unknown as Ctx;
  const planner = new WoundPlanner(ctx, () => false, fracture);
  const entry = nextCapsuleHit();
  expect(raySkin(body.mesh, body.rig, null, origin, dir, 5, entry)).toBe(true);
  expect(entry.bone).toBe(B.foreArmL);
  const shoot = (options: Partial<DamageInfo> = {}) => planner.onBody(body, {
    type: 'bullet', source: 'harrow', amount: 60, force: 20, throughBody: true,
    point: entry.point, bone: entry.bone, surface: entry.surface, dir, ...options,
  }, 0.6);
  return { body, origin, entry, hits, planner, pelletExit, play, fracture, shoot };
}

describe('one shot across a posed body', () => {
  it('follows the Harrow across the gap at full depth, damaging the victim only once', async () => {
    const { body, origin, hits, planner, pelletExit, play, fracture } = setup(0.014, 0.7);
    const r = await makeRange();
    const enemy = r.enemies.add(0, 0, 100);
    const damage = r.enemies.applyDamage.bind(r.enemies);
    r.enemies.raycastAll = (o, d, limit) => {
      const hit = nextCapsuleHit();
      return raySkin(body.mesh, body.rig, null, o, d, limit, hit) ? [{ ...hit, enemy }] : [];
    };
    r.enemies.applyDamage = (e, d) => {
      const result = damage(e, d);
      if (!result.blocked) planner.onBody(body, d, result.dealt / e.maxHealth);
      return result;
    };
    const gun = WEAPONS.harrow;
    r.combat.fireRay(origin, dir, { team: 'player', source: gun.id, damage: gun.damage, penetrate: gun.penetration });
    expect(enemy.hits).toHaveLength(1);
    expect(enemy.health).toBe(100 - gun.damage);
    expect(hits.map(h => [h.bone, h.kind, h.surface?.mask])).toEqual([
      [B.foreArmL, WoundKind.hole, 2], [B.foreArmL, WoundKind.exit, 2],
      [B.chest, WoundKind.hole, 1], [B.chest, WoundKind.exit, 1],
    ]);
    for (const [i, hit] of hits.entries()) {
      const depth = hit.point.clone().sub(hits[0]!.point).dot(dir);
      expect(hit.trackDepth).toBeCloseTo(depth, 6);
      expect(hit.point.distanceTo(hits[0]!.point.clone().addScaledVector(dir, depth))).toBeLessThan(1e-6);
      expect(hit.dir.dot(dir)).toBe(i % 2 ? -1 : 1);
      if (i) expect(depth).toBeGreaterThan(hits[i - 1]!.trackDepth!);
    }
    expect(hits[3]!.trackDepth).toBeGreaterThan(0.8);
    expect(pelletExit).toHaveBeenCalledExactlyOnceWith('harrow', hits[0]!.point, hits[3]!.point);
    expect(fracture).toHaveBeenCalledExactlyOnceWith(body, B.foreArmL);
    expect(play).toHaveBeenCalledWith('bone_snap', expect.anything());
  });

  it.each(['smg', 'harrow'])('keeps the %s limb exit when the remaining budget cannot reach another part', source => {
    const { body, entry, hits, pelletExit, shoot } = setup();
    // The old unrestricted 65 cm back-face search picked the chest and discarded the arm exit.
    const far = nextCapsuleHit();
    expect(raySkin(body.mesh, body.rig, null, entry.point, dir, 0.65, far, true)).toBe(true);
    expect(far.bone).toBe(B.chest);
    shoot({ source, throughBody: false });
    expect(hits.map(h => [h.bone, h.kind])).toEqual([[B.foreArmL, WoundKind.hole], [B.foreArmL, WoundKind.exit]]);
    expect(pelletExit).toHaveBeenCalledExactlyOnceWith(source, hits[0]!.point, hits[1]!.point, body.bones[B.foreArmL]);
  });

  it('spends the Harrow budget once per victim and reports the remaining range from each contact', async () => {
    const r = await makeRange();
    const line = [-5, -9, -12].map(z => r.enemies.add(0, z));
    r.combat.fireRay(new THREE.Vector3(0, 1, 0), dir, {
      team: 'player', source: 'harrow', damage: 60, penetrate: WEAPONS.harrow.penetration, maxDistance: 15,
    });
    expect(line.map(e => e.hits.map(h => h.throughBody))).toEqual([[true], [false], []]);
    for (const e of line.slice(0, 2)) {
      const hit = e.hits[0]!;
      expect(hit.trackLimit).toBeCloseTo(15 + hit.point.z);
    }
  });

  it.each(['smg', 'harrow'])('leaves clear air behind a %s arm hit when the ray misses the trunk', source => {
    const { hits, pelletExit, shoot } = setup(0.5);
    shoot({ source, throughBody: source === 'harrow' });
    expect(hits.map(h => h.bone)).toEqual([B.foreArmL, B.foreArmL]);
    expect(pelletExit).toHaveBeenCalledExactlyOnceWith(source, hits[0]!.point, hits[1]!.point);
  });

  it('keeps hollow points in the first part and clips crossings to the world and range', () => {
    const { hits, shoot, pelletExit } = setup();
    shoot({ load: 'hp', throughBody: false });
    expect(hits.map(h => h.kind)).toEqual([WoundKind.hole]);
    expect(pelletExit).not.toHaveBeenCalled();
    hits.length = 0;
    shoot({ trackLimit: 0.15 });
    expect(hits.map(h => h.bone)).toEqual([B.foreArmL, B.foreArmL]);
    hits.length = 0;
    shoot({ trackLimit: 0.35 });
    expect(hits.map(h => h.bone)).toEqual([B.foreArmL, B.foreArmL, B.chest]);
  });

  it('respects a fitted plate between the arm and trunk unless the round can pierce it', () => {
    const { body, hits, shoot } = setup();
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.05), new THREE.MeshBasicMaterial());
    body.bones[B.chest]!.add(plate);
    plate.position.set(0, 0.1, 0.2);
    registerImpactPlate(plate, 0);
    body.root.updateMatrixWorld(true);
    hits.length = 0;
    shoot();
    expect(hits.map(h => h.bone)).toEqual([B.foreArmL, B.foreArmL]);
    hits.length = 0;
    shoot({ armorPiercing: true });
    expect(hits.map(h => h.bone)).toEqual([B.foreArmL, B.foreArmL, B.chest, B.chest]);
    hits.length = 0;
    shoot({ load: 'ap' });
    expect(hits.map(h => h.bone)).toEqual([B.foreArmL, B.foreArmL, B.chest, B.chest]);
  });

  it('keeps ballistic marks local without changing melee or explosive wear', () => {
    for (const part of ['head', 'limb', 'trunk'] as const) {
      expect(wearScaleOf({ type: 'bullet', source: 'harrow' }, part)).toBe(0);
      expect(wearScaleOf({ type: 'pellet', source: 'shotgun' }, part)).toBe(0);
      expect(wearScaleOf({ type: 'melee', source: 'fists' }, part)).toBe(part === 'trunk' ? 0.25 : 0.45);
      expect(wearScaleOf({ type: 'explosive', source: 'rocket' }, part)).toBe(1);
    }
  });
});
