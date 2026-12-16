import { Bone, BufferAttribute, Group, Mesh, PlaneGeometry, Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BLOOD_MAP_LAYERS, BloodSurfacePool, buildWalkMesh } from '../characters/anatomy/bloodSurface';
import type { LoadedModel } from '../characters/model';
import { HumanoidBone as H, humanoidRig } from '../characters/rig';
import type { CharacterInstance, Ctx, SeveredLimb } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { BloodField } from './blood';
import { BodyFilter, LimbFilter, Rag } from './rag';
import type { SpurtField } from './spurt';
import { SurfaceBloodField } from './surfaceBlood';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

/** Two isolated parts of the standard Rag, meeting on the chest's +Z
 * face. A flat UV grid and a separate real gear map make slip measurable. */
async function stage(loose = false) {
  const physics = await Physics.create();
  physics.world.gravity = v();
  const scene = new Scene();
  const time = { elapsed: 0, dt: 1 / 120 };
  const pool = new BloodSurfacePool();
  const contact = vi.fn();
  const ctx = { time, physics, render: { decals: { contact, add: vi.fn() } } } as unknown as Ctx;
  const blood = new BloodField(ctx);
  const wet = blood.contacts!;
  const field = new SurfaceBloodField(ctx, blood, {} as SpurtField, pool);
  const rig = humanoidRig('exchange');
  const actor = (bone: number, limb = false) => {
    const root = new Group();
    scene.add(root);
    const bones = rig.bones.map(() => new Bone());
    root.add(...bones);
    const chest = bone === H.chest;
    const geo = new PlaneGeometry(0.4, 0.4, 10, 10).translate(0, chest ? 0.1 : 0, chest ? 0.14 : -0.044);
    const n = geo.attributes.position!.count;
    geo.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(n * 4).fill(bone), 4));
    geo.setAttribute('skinWeight', new BufferAttribute(new Uint8Array(n * 4).fill(255), 4));
    const mesh = buildWalkMesh({
      attributes: geo.attributes, lods: [geo, geo], meta: { rigBoneCount: bones.length },
    } as unknown as LoadedModel);
    const a = { walkMesh: mesh, bindPositions: bones.map(() => v()), interior: geo, bloodPool: pool };
    const setBloodMapLayer = vi.fn();
    const char = { root, bones, rig, a, setBloodMapLayer } as unknown as CharacterInstance;
    const piece = { root, bones, a, setBloodMapLayer } as unknown as SeveredLimb;
    const mask = new Uint8Array(bones.length);
    mask[bone] = 1;
    const rag = new Rag(physics, char, {
      chainRoot: bone, mask, seeds: null, ...(limb ? LimbFilter : BodyFilter), restitution: 0, friction: 0.5,
    });
    const body = rag.parts[0]!.body;
    function pose(p: Vector3, vz: number) {
      body.setTranslation(p, true);
      body.setRotation(new Quaternion(), true);
      body.setAngvel(v(), true);
      body.setLinvel(v(0, 0, vz), true);
      rag.preStep(time.dt);
    }
    return { char, piece, rag, pose, body, setBloodMapLayer };
  };
  const glove = actor(H.handL, loose);
  const vest = actor(H.chest);
  const plate = new Mesh();
  plate.position.set(0, 0.1, 0.155);
  plate.userData.bloodGear = { w: 0.34, h: 0.3, depth: 0.05 };
  vest.char.bones[H.chest]!.add(plate);
  function step(offset: number, drift = 0, z = 0.18, reverse = false) {
    time.elapsed += 1 / 30;
    glove.pose(v(drift + offset, 1.1, z), -3);
    vest.pose(v(drift, 1, 0), 1.2);
    physics.step(time.dt);
    const before = vest.body.linvel();
    glove.rag.drive();
    vest.rag.drive();
    if (reverse) wet.body(vest.char, vest.rag, field);
    wet.body(loose ? glove.piece : glove.char, glove.rag, field);
    if (!reverse) wet.body(vest.char, vest.rag, field);
    field.update(time.dt);
    expect(vest.body.linvel()).toEqual(before);
  }
  return { physics, time, blood, wet, field, pool, contact, glove, vest, step };
}

describe('transfer between loaded Rapier contacts', () => {
  it('presses a fitted plate and its atlas, streaks with relative slip, then leaves a terminal panel mark', async () => {
    const { physics, wet, field, pool, contact, glove, vest, step } = await stage();
    wet.glove(glove.char, H.handL, 1);
    step(-0.06, 0, 0.27);
    expect(wet.exchanges).toBe(0);
    step(-0.06);
    expect(wet.exchanges).toBe(1);
    const slot = field.gear.slots[0]!;
    expect(field.gear.coverageAt(slot, -0.06, 0)).toBeGreaterThan(0.4);
    expect(field.gear.coverageAt(slot, -0.07, -0.07)).toBeGreaterThan(0.15);
    expect(field.gear.coverageAt(slot, -0.06, -0.07)).toBe(0);
    expect(field.gear.coverageAt(slot, 0.07, 0)).toBe(0);
    expect(pool.sampleUv(pool.layerOf(vest.char), 0.35, 0.5)[0]).toBeGreaterThan(0.4);
    for (let i = 0; i < 8; i++) step(-0.06, 0.3, 0.18, true);
    expect(wet.exchanges).toBe(1);
    step(0.07, 0.3);
    expect(wet.slides).toBe(1);
    expect(field.gear.coverageAt(slot, 0.025, 0)).toBeGreaterThan(0.1);
    expect(field.gear.coverageAt(slot, 0.025, 0.125)).toBe(0);
    expect(field.activeEmitters).toBe(0);
    expect(field.activeDroplets).toBe(0);
    const panel = physics.addStaticBox(v(0, 1, 0.187), v(0.6, 0.6, 0.05), null, 'concrete');
    step(2);
    expect(contact).toHaveBeenCalledTimes(1);
    const [p, n] = contact.mock.calls[0]!;
    wet.touch(glove.char, H.handR, p, n, panel, field);
    expect(wet.relays).toBe(0);
    for (let i = 0; i < 10; i++) step(2, i % 2 ? 0.2 : -0.2);
    expect(wet.deposits).toBeLessThanOrEqual(6);
    physics.world.free();
  });

  it('a wound supplies the contacting face only and routine repaint does not replenish it', async () => {
    const { physics, wet, field, glove, step } = await stage();
    const open = vi.spyOn(wet, 'wound');
    function bleed(tier: 1 | 2, facing: number) {
      const mat = glove.char.bones[H.handL]!.matrixWorld;
      const point = v(0, 0, -0.044).applyMatrix4(mat);
      const normal = v(0, 0, facing).transformDirection(mat);
      field.bleedWound(glove.char, { bone: H.handL, point, normal, tier, withSpurt: false });
    }
    bleed(1, 1);
    step(0);
    expect(wet.exchanges).toBe(0);
    bleed(2, -1);
    step(0);
    expect(wet.exchanges).toBe(1);
    bleed(2, -1);
    step(0);
    expect(open).toHaveBeenCalledTimes(2);
    expect(wet.exchanges).toBe(1);
    physics.world.free();
  });

  it('keeps the maker off its queued drag and short smear while another carrier can lift them', async () => {
    const { physics, wet, field, blood, glove, vest } = await stage();
    physics.addStaticBox(v(0, -0.1), v(3, 0.1, 2), null, 'concrete');
    physics.flushQueries();
    blood.drag(v(0, 0.2), 1, 0, 2, glove.char);
    blood.smear(v(-1, 0.2), 1, 0, 0.65, 0, true, glove.char);
    blood.update(1 / 60);
    const lift = (char: CharacterInstance) => {
      wet.touch(char, H.handL, v(1.25), v(0, 1), null, field);
      wet.touch(char, H.handR, v(-1), v(0, 1), null, field);
    };
    lift(glove.char);
    expect(wet.pickups).toBe(0);
    lift(vest.char);
    expect(wet.pickups).toBe(2);
    physics.world.free();
  });

  it('leaves a separate trailing edge on heavy slides and runs out on a clean support', async () => {
    const { physics, wet, contact, vest, step } = await stage();
    wet.wound(vest.char, H.chest, v(0, 0.1, 0.14), 3, 8, v(0, 0, 1));
    physics.addStaticBox(v(0, 1, 0.187), v(5, 0.6, 0.05), null, 'concrete');
    step(2);
    step(2, 0.2);
    expect(contact).toHaveBeenCalledTimes(3);
    expect(contact.mock.calls[2]![3]).toBeLessThan(contact.mock.calls[1]![3]);
    for (let i = 2; i <= 15; i++) step(2, i * 0.2);
    expect(wet.deposits).toBeLessThan(7);
    expect(wet.pickups).toBe(0);
    physics.world.free();
  });

  it('moves a wet glove to its loose chain, rejects the original owner and dries without refilling', async () => {
    const { physics, time, wet, glove, vest, pool, step } = await stage(true);
    wet.glove(vest.char, H.handL, 1);
    wet.split(vest.char, glove.piece, glove.rag, false);
    wet.forget(vest.char, glove.rag.mask);
    step(0);
    expect(wet.exchanges).toBe(0);
    expect(pool.layerOf(glove.piece)).toBeGreaterThanOrEqual(0);
    expect(pool.layerOf(vest.char)).toBe(-1);
    wet.forget(vest.char);
    step(0, 0, 0.18, true);
    expect(wet.exchanges).toBe(1);
    time.elapsed += 300;
    step(-0.06);
    expect(wet.exchanges).toBe(1);
    physics.world.free();
  });

  it('gives a loose recipient its own disposable layer and never evicts an active bleed to get one', async () => {
    const { physics, field, glove, pool } = await stage(true);
    const press = () => field.paintContact(glove.piece, H.handL, v(0, 0, -0.044), 0.85);
    expect(press()).toBe(true);
    expect(glove.setBloodMapLayer).toHaveBeenCalledWith(1);
    for (let i = 0; i < BLOOD_MAP_LAYERS; i++) pool.acquire({}, 3, i);
    expect(glove.setBloodMapLayer).toHaveBeenLastCalledWith(0);
    expect(press()).toBe(false);
    expect(pool.layerOf(glove.piece)).toBe(-1);
    physics.world.free();
  });
});
