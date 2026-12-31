import { readFileSync } from 'node:fs';
import { Matrix4, MeshBasicMaterial, PerspectiveCamera, Scene, SkinnedMesh, Vector3 } from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Character, SeveredPart, type ArchetypeData } from '../characters/Character';
import { archetypeById, rigFor } from '../characters/archetypes';
import { insideBodies } from '../characters/insideCap';
import { parseModel } from '../characters/model';
import { HumanoidBone as B } from '../characters/rig';
import { buildInterior, measureBody } from '../characters/anatomy/build';
import { buildWalkMesh, BloodSurfacePool } from '../characters/anatomy/bloodSurface';
import { WoundKind, WoundRegion } from '../characters/anatomy/wounds';
import { captureEdges } from '../characters/anatomy/looseMaterial';
import { CG, type Ctx, type DamageInfo } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Physics, groups } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import { MESS, MessTuning, stillSkeleton } from './mess';
import { propContacts } from './restProps';
import type { Rag } from './rag';

// The lining and loose chips from before gore 13, which `?gore13=0` still draws.
vi.mock('../core/gore13', () => ({ Gore13: { solid: false, flaps: false, chest: false, head: false } }));

const raw = readFileSync('public/assets/characters/trooper.bin');
const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const def = archetypeById('trooper'), rig = rigFor(def), material = new MeshBasicMaterial();
const bones = model.meta.skeleton, children: number[][] = bones.map(() => []);
bones.forEach((s, i) => { if (s.parent >= 0) children[s.parent]!.push(i); });
const bindPositions = bones.map(s => new Vector3(...s.pos)), pool = new BloodSurfacePool();
const measure = measureBody(model, rig, bindPositions);
const a: ArchetypeData = {
  id: def.id, def, rig, model, material, woundMaterial: material, woundDiscardMaterial: material,
  farMaterial: material, interiorMaterial: material, backingMaterial: material, time: { elapsed: 0 },
  bindPositions, children, boneCount: bones.length, volumes: measure.volumes, bloodPool: pool, walkMesh: buildWalkMesh(model),
  bindInverses: bindPositions.map(p => new Matrix4().makeTranslation(-p.x, -p.y, -p.z)),
  interior: buildInterior(model, rig, bindPositions, 17, 1, measure),
  interiorFar: buildInterior(model, rig, bindPositions, 17, 0.5, measure),
  acquireLimb: () => new SeveredPart(a),
};
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const at = v(0.1, 0.1416, 0.05594917), normal = v(-0.2580973, -0.0476689, 0.9649422).normalize();
const entry = { kind: WoundKind.hole, bone: B.shinL, point: at, dir: normal.clone().negate(), radius: 0.0125,
  depth: 0.05, ragged: 0.4, surface: { point: at, normal, part: -1, mask: WoundRegion.legL } };
const scene = new Scene(), count = insideBodies.length, enabled = Gore6.aging;
const camera = new PerspectiveCamera(70, 1.6, 0.1, 200);
const player = { alive: true, position: v(7, 1, 0), velocity: v(), eye: v(7, 1.6, 0) };
let physics: Physics, ctx: Ctx, gore: Gore;
function spawn() {
  const c = new Character(a);
  c.reset();
  c.releaseHook = body => { body.root.removeFromParent(); body.reset(); };
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}
function patch(c: Character | SeveredPart) {
  return (c.root.getObjectByName('torn-surface') as SkinnedMesh).geometry.attributes.position!;
}
function draw(c: Character | SeveredPart, now: number) {
  a.time.elapsed = now;
  c.root.updateMatrixWorld(true);
  c.skeleton.update();
}
function settle() {
  const c = spawn();
  for (let i = 0; i < 3; i++) c.wound(entry);
  draw(c, 1);
  c.root.rotation.z = 0.7;
  draw(c, 1.02);
  stillSkeleton(c, true);
  for (let i = 1; i <= 48; i++) draw(c, 1.02 + i / 60);
  return c;
}
function maxGap(p: ArrayLike<number>, q: ArrayLike<number>) {
  let max = 0;
  expect(p.length).toBe(q.length);
  for (let i = 0; i < p.length; i++) max = Math.max(max, Math.abs(p[i]! - q[i]!));
  return max;
}
beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(v(0, -0.5), v(50, 0.5, 50), null, 'concrete');
  physics.flushQueries();
  ctx = makeCtx({
    physics, player: player as unknown as Ctx['player'],
    render: { camera, scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
    characters: { spawn, bloodPool: pool } as unknown as Ctx['characters'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
});
afterEach(() => {
  vi.restoreAllMocks();
  Gore6.aging = enabled;
  MessTuning.push = true;
  MessTuning.eased = null;
  player.position.set(7, 1, 0);
  player.velocity.setScalar(0);
  gore.clear();
  scene.clear();
  pool.clear();
  insideBodies.length = count;
  a.time.elapsed = 0;
});

describe('the same surface after five minutes', () => {
  it('finishes the last bend, parks every solver and recovers on a reused instance', () => {
    const c = settle(), data = patch(c), posed = data.array.slice();
    const step = vi.spyOn(c, 'settleEdges');
    const version = c.skeleton.boneTexture!.version;
    for (let i = 0; i < 150; i++) draw(c, 2 + i * 2);
    expect(step).not.toHaveBeenCalled();
    expect(c.skeleton.boneTexture!.version).toBe(version);
    expect(maxGap(posed, patch(c).array)).toBe(0);
    c.setLod(2);
    const snap = c.snapshot();
    expect(snap.folds).toHaveLength(1);
    expect(snap.folds![0]!.points.some(value => Math.abs(value) > 100)).toBe(true);
    stillSkeleton(c, false);
    c.reset();
    expect(c.snapshot().folds).toBeUndefined();
    const back = spawn();
    back.restore(snap);
    back.setDry(1);
    stillSkeleton(back, true);
    for (const t of [302, 302.016, 602]) draw(back, t);
    expect(maxGap(posed, patch(back).array)).toBeLessThan(0.00012);
    expect(back.snapshot().folds).toEqual(snap.folds);
    expect(back.snapshot().wounds.damage).toEqual(snap.wounds.damage);
  });

  it('holds the set bend more strongly when shaken and releases it at the wetted site', () => {
    const c = settle(), snap = c.snapshot();
    function movement(dry: number) {
      const body = spawn();
      body.restore(snap);
      body.setDry(dry);
      draw(body, 301);
      stillSkeleton(body, true);
      const rest = patch(body).array.slice();
      stillSkeleton(body, false);
      let peak = 0;
      for (let frame = 1; frame <= 12; frame++) {
        body.root.position.x = 0.045 * frame;
        draw(body, 307 + frame / 60);
        peak = Math.max(peak, maxGap(rest, patch(body).array));
      }
      if (dry) {
        expect(body.dryAt(entry.surface)).toBe(1);
        body.wound(entry);
        expect(body.dryAt(entry.surface)).toBe(0);
        expect(body.woundCells[0]!.hits).toBe(4);
        draw(body, 350);
        expect(body.dryAt(entry.surface)).toBe(1);
      }
      return peak;
    }
    const dry = movement(1), wet = movement(0);
    expect(wet).toBeGreaterThan(0.001);
    expect(dry).toBeLessThan(wet * 0.7);
  });

  it('a separated part receives its own bend and UV stain and the donor can be reused', () => {
    const c = settle();
    const layer = pool.acquire(c, 0, 1);
    pool.data.set([191, 180], layer * 131072);
    c.setBloodMapLayer(layer + 1);
    const before = c.snapshot();
    const leg = c.spawnSevered(B.shinL) as SeveredPart;
    const inside = leg.root.getObjectByName('torn-surface')!.parent as SkinnedMesh;
    const received = captureEdges(inside);
    expect(received).toEqual(before.folds);
    const copy = pool.layerOf(leg);
    expect(copy).toBeGreaterThanOrEqual(0);
    expect(copy).not.toBe(layer);
    stillSkeleton(c, false);
    c.reset();
    draw(leg, 2);
    expect(captureEdges(inside)).toEqual(received);
    expect(pool.sampleUv(copy, 0, 0)[0]).toBeCloseTo(191 / 255);
    leg.release();
    expect(pool.activeCount).toBe(0);
  });

  it('can revert to a material-only snapshot without capturing any moving rows or UV data', () => {
    Gore6.aging = false;
    const c = settle();
    pool.acquire(c, 0, 1);
    pool.data.set([191, 180], 0);
    expect(c.snapshot().paint).toBeUndefined();
    expect(c.snapshot().folds).toBeUndefined();
  });
});

function tick(n = 1, hz = 60) {
  for (let i = 0; i < n; i++) {
    ctx.time.tick(1 / hz);
    a.time.elapsed = ctx.time.elapsed;
    physics.step(ctx.time.dt);
    gore.update();
  }
}
function aim(z: number) {
  camera.position.set(0, 1.6, z);
  camera.lookAt(v());
  camera.updateMatrixWorld(true);
}
function drop(x = 0, z = 0) {
  const c = spawn();
  c.root.position.set(x, 0.35, z);
  c.root.rotation.x = -Math.PI / 2;
  c.root.updateMatrixWorld(true);
  gore.ragdoll(c, { limp: true, velocity: v(0, -0.6) });
  const owner = gore['owned'].get(c)!;
  for (let i = 0; i < 540 && owner.rag!.active; i++) tick();
  expect(owner.rag!.resting).toBe(true);
  return owner;
}
function board(rag: Rag, mode: string, speed = 5) {
  const { world, R } = physics;
  const z = rag.center.z + (mode === 'miss' ? 3 : 0);
  const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setGravityScale(0)
    .setTranslation(rag.restMin.x - 0.55, 0.17, z).setLinvel(mode === 'retreat' ? -speed : speed, 0, 0));
  const shape = world.createCollider(R.ColliderDesc.cuboid(0.12, 0.13, 0.43)
    .setDensity(mode === 'light' ? 1 : 1100).setSensor(mode === 'sensor')
    .setCollisionGroups(groups(CG.Debris, CG.World | CG.Debris)), body);
  propContacts.get(physics)!.watch(shape, 0.48, mode === 'inert');
  if (mode === 'removed') world.removeRigidBody(body);
  return body;
}

describe('a resting chain in the actual game systems', () => {
  it.each([30, 60, 120])('a moving board wakes a five-minute-old baked sleeper, then both can rest at %i Hz', hz => {
    aim(4);
    const old = drop(), rag = old.rag!, origin = rag.center.clone();
    expect(gore['bake'](old)).toBe(true);
    for (let i = 0; i < 6000; i++) ctx.time.tick(0.05);
    tick(2);
    expect(gore.stats().far).toBe(1);
    expect(old.dry).toBe(1);
    const moving = board(rag, 'hit'), fields = propContacts.get(physics)!;
    try {
      for (let i = 0; i < Math.ceil(hz * 0.42) && !rag.active; i++) tick(1, hz);
      expect(rag.active).toBe(true);
      expect(fields.pending).toBe(false);
      expect(gore.stats().far).toBe(0);
      expect(gore.mess.stats().pushWakes).toBe(1);
      expect(gore['bodies'][0]!.dry).toBe(1);
      expect(gore['bodies'][0]!.char).not.toBe(old.char);
      expect(moving.linvel().x).toBeCloseTo(5);
      expect(moving.collider(0).collisionGroups()).toBe(groups(CG.Debris, CG.World | CG.Debris));
      tick(hz * 6, hz);
      expect(rag.resting).toBe(true);
      expect(rag.center.x).toBeGreaterThan(origin.x + 0.04);
      expect(gore['bodies'][0]!.dry).toBe(1);
      expect(gore['bodies'][0]!.pooled).toBe(true);
    } finally { physics.world.removeRigidBody(moving); }
  });

  it.each(['off', 'sensor', 'removed', 'retreat', 'miss', 'light', 'slow', 'no push'])('ignores a %s contact', mode => {
    aim(3);
    const chain = drop().rag!, start = chain.center.clone();
    const moving = board(chain, mode, mode === 'slow' ? 0.5 : 5);
    try {
      Gore6.aging = mode !== 'off';
      MessTuning.push = mode !== 'no push';
      tick(mode === 'slow' ? 150 : 28);
      expect(gore.mess.stats().pushWakes).toBe(0);
      expect(chain.resting).toBe(true);
      expect(chain.center.distanceTo(start)).toBe(0);
    } finally { if (moving.isValid()) physics.world.removeRigidBody(moving); }
  });

  it('an inert fragment slows, turns and rests against the chain without entering gameplay queries', () => {
    aim(3);
    const corpse = drop(), chain = corpse.rag!;
    const moving = board(chain, 'inert');
    try {
      const original = moving.collider(0).collisionGroups();
      const before = chain.center.clone();
      for (let i = 0; i < 24 && !chain.active; i++) tick();
      expect(chain.active).toBe(true);
      const mask = groups(0x0fff, 0x0fff);
      expect(moving.collider(0).collisionGroups() & mask).toBe(original);
      expect(chain.parts[0]!.body.collider(0).collisionGroups() >>> 16 & 0x0fff).toBe(CG.Ragdoll);
      tick(12);
      expect(moving.linvel().x).toBeLessThan(4);
      expect(chain.center.distanceTo(before)).toBeGreaterThan(0.005);
      expect(gore.mess.stats().pushWakes).toBe(1);
      const c = chain.parts[0]!.body.collider(0), current = c.collisionGroups();
      expect(current & ~mask).not.toBe(0);
      expect(gore.carry(corpse.char, (_, speed) => speed.set(1, 0, 0), 1, 1)).not.toBeNull();
      expect(c.collisionGroups()).toBe(current & mask);
    } finally { physics.world.removeRigidBody(moving); }
  });

  it('a pre-step contact cannot wake an actor the library has already reused', () => {
    aim(3);
    const corpse = drop(), rag = corpse.rag!;
    const moving = board(rag, 'inert');
    const actor = corpse.char as Character;
    actor.reset();
    actor.root.position.set(4, 0.1, 5);
    actor.root.updateMatrixWorld(true);
    try {
      for (let i = 0; i < 21; i++) {
        ctx.time.tick(1/60);
        physics.step(ctx.time.dt);
      }
      expect(rag.active).toBe(false);
      expect(gore.mess.stats().pushWakes).toBe(0);
      expect(actor.root.position).toEqual(v(4,0.1,5));
    } finally { physics.world.removeRigidBody(moving); }
  });

  it('a held, baked piece keeps its original age and follows the hand, then re-settles', () => {
    aim(3);
    const old = drop(), c = old.char, point = c.bones[B.upperArmR]!.getWorldPosition(v());
    const hit = gore.sever(c, 'armR', { amount:0, type:'melee', point, dir:v(-1), force:18, source:'execute_arm' })!.limb!;
    const piece = gore['limbs'][0]!;
    tick(540);
    expect(piece.rag.resting).toBe(true);
    const start = piece.rag.center.clone(), birth = piece.dryFrom, weight = piece.rag.mass;
    expect(gore['bakeLimb'](piece)).toBe(true);
    for (let i = 0; i < 6000; i++) ctx.time.tick(0.05);
    tick(36);
    expect(piece.slot).toBeGreaterThanOrEqual(0);
    expect(piece.dry).toBe(1);
    expect(piece.rag.center.distanceTo(start)).toBe(0);
    const hand = start.clone().add(v(0, 0.8));
    for (let i = 0; i < 48; i++) {
      hand.x -= 2 / 60;
      expect(gore.holdPart(hit, hand)).toBe(true);
      tick();
    }
    const actual = v();
    gore.centerOf(hit, actual);
    expect(actual.distanceTo(hand)).toBeLessThan(0.08);
    expect(piece.slot).toBe(-1);
    expect(piece.piece.root.parent).toBe(scene);
    expect(piece.rag.active).toBe(true);
    expect(piece.rag.mass).toBeCloseTo(weight);
    expect(piece.rag.center.y).toBeGreaterThan(start.y + 0.45);
    expect(gore.holdPart(hit, null, v(-2))).toBe(true);
    tick(540);
    expect(piece.rag.resting).toBe(true);
    expect(piece.rag.center.distanceTo(start)).toBeGreaterThan(0.7);
    expect(piece.dryFrom).toBe(birth);
    expect(piece.dry).toBe(1);
  });

  it('a fresh local film and its finite supply follow the separated chain, once', () => {
    aim(3);
    const donor = drop(), c = donor.char;
    for (let i = 0; i < 6000; i++) ctx.time.tick(0.05);
    tick(33);
    const point = c.bones[B.shinL]!.getWorldPosition(v());
    const hit = { region:'legL' as const, surface:entry.surface, bone:entry.bone, distance:0, normal, point, handle:donor };
    gore.damageCorpse(hit, { type:'bullet', point, dir:v(0,-1), amount:6, source:'smg', force:3 });
    const film = donor.looseFilm;
    expect(film).toBeDefined();
    const result = gore.sever(c, 'legL', { amount:0, type:'melee', point, dir:v(1), force:18, source:'kick' });
    expect(result?.limb).toBeDefined();
    const leg = gore['limbs'][0]!;
    expect(leg.looseFilm).toBe(film);
    expect(donor.looseFilm).toBeUndefined();
    expect(leg.dryFrom).toBe(donor.dryFrom);
    expect(leg.dry).toBe(1);
    const shed = vi.spyOn(gore.blood, 'shed').mockReturnValue(true);
    const target = point.clone();
    for (let i = 0; i < 45; i++) {
      target.x += 0.03;
      gore.holdPart(result!.limb!, target);
      tick();
    }
    expect(shed.mock.calls.filter(([, , size]) => size === 1.7 || size === 1.15)).toHaveLength(2);
    expect(leg.looseFilm).toBeUndefined();
    expect(leg.dry).toBe(1);
  });

  it('bounds searches under load and makes none after the last prop retires', () => {
    aim(3);
    const chain = drop().rag!, fields = propContacts.get(physics)!;
    const movers = Array.from({ length: 72 }, () => board(chain, 'miss'));
    const query = vi.spyOn(physics.world, 'collidersWithAabbIntersectingAabb');
    try {
      fields.step(1 / 60, player.position, () => false);
      expect(query.mock.calls.length).toBeGreaterThan(0);
      expect(query.mock.calls.length).toBeLessThanOrEqual(6);
      expect(fields.checks).toBeLessThanOrEqual(24);
    } finally { for (const body of movers) physics.world.removeRigidBody(body); }
    for (let i = 0; i < 6; i++) fields.step(1 / 60, player.position, () => false);
    expect(fields.pending).toBe(false);
    query.mockClear();
    tick(10);
    expect(query).not.toHaveBeenCalled();
  });

  it('promotes on a straight approach before the protected near view and keeps the cap and RNG', () => {
    aim(21);
    const first = drop(), other = drop(36);
    tick(200);
    MessTuning.eased = { ...MESS.standard, drawn: 1, full: 0 };
    tick(30);
    expect(gore['farBodies'][0]?.rag).toBe(first.rag);
    const pose = gore['farBodies'][0]!.snap.pose;
    aim(first.rag!.center.z + 13);
    const random = vi.spyOn(Math, 'random');
    for (let i = 0; i < 20; i++) { ctx.time.tick(1 / 60); gore.mess.update(); }
    expect(random).not.toHaveBeenCalled();
    expect(gore['farBodies'][0]?.rag).toBe(other.rag);
    expect(gore['bodies']).toHaveLength(1);
    expect(gore['bodies'][0]!.rag).toBe(first.rag);
    expect((gore['bodies'][0]!.char as Character).snapshot().pose).toEqual(pose);
    expect(first.rag!.resting).toBe(true);
  });

  it('a subsequent hit keeps the worn region and a second contact finds the new local film', () => {
    aim(3);
    const old = drop();
    for (let i = 0; i < 6000; i++) ctx.time.tick(0.05);
    tick(33);
    expect(old.dry).toBe(1);
    const point = old.char.bones[B.shinL]!.getWorldPosition(v());
    const hit = { region: 'legL' as const, surface: entry.surface, bone: entry.bone, distance: 0, normal, point, handle: old };
    const damage: DamageInfo = { amount: 6, type: 'bullet', dir: v(0, -1), source: 'smg', point, force: 3 };
    const spray = vi.spyOn(gore.blood, 'spray');
    gore.damageCorpse(hit, { ...damage });
    expect(old.rag!.active).toBe(true);
    expect(spray.mock.calls[0]![3]).toBeCloseTo(2.4);
    const owner = old.char as Character;
    expect(owner.dryAt(entry.surface)).toBe(0);
    const cell = owner.woundCells[0]!, loss = cell.loss;
    spray.mockClear();
    gore.damageCorpse(hit, { ...damage });
    expect(spray.mock.calls[0]![3]).toBe(7);
    expect(cell.loss).toBeGreaterThan(loss);
    expect(old.dry).toBe(1);
    expect(old.pooled).toBe(true);
  });

  it('a foreground sleeper in plain sight cannot block an approaching one', () => {
    aim(22);
    const front = drop(0, 6), behind = drop(), out = drop(35);
    tick(240);
    expect(gore['bake'](front)).toBe(true);
    expect(gore['bake'](behind)).toBe(true);
    MessTuning.eased = { ...MESS.standard, drawn:1, full:0 };
    aim(behind.rag!.center.z + 13);
    tick(40);
    expect(gore['farBodies'].some(f => f.rag === front.rag)).toBe(true);
    expect(gore['farBodies'].some(f => f.rag === out.rag)).toBe(true);
    expect(gore['bodies']).toHaveLength(1);
    expect(gore['bodies'][0]!.rag).toBe(behind.rag);
  });
});
