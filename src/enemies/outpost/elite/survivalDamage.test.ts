/**
 * The survival side's two changes to the shared damage model, through the real one: a bolt-on visor (`PlateSpec.over`) is
 * met before the helmet under it, and a fire coating (`Enemy.burnRules`) sheds most of a flame.
 */
import { readFileSync } from 'node:fs';
import { parseModel } from '../../../characters/model';
import { eliteLook, fitElite, refitElite } from '../../../characters/elite/kit';
import type { Character } from '../../../characters/Character';
import { rayKit, raySkin } from '../../../gore/surface';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { HumanoidBone as B } from '../../../characters/rig';
import type { CapsuleHit, CharacterInstance, Ctx, DamageInfo } from '../../../core/contracts';
import type { EnemyId } from '../../../core/gameplay';
import { makeCtx } from '../../../sandbox/harness';
import { WEAPONS } from '../../../weapons/data';
import { EnemyManager } from '../../EnemyManager';
import type { Enemy } from '../../Enemy';

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), setHurt: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn() };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn() } as unknown as CharacterInstance;
}

function spawn(id: EnemyId): { manager: EnemyManager; e: Enemy } {
  const player = { position: new THREE.Vector3(), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const gore = { wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (t: EnemyId) => character(t) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const e = manager.spawn(id, new THREE.Vector3(0, 0, -6))!;
  e.dist = 6;
  e.yaw = 0;
  return { manager, e };
}

/** A Harrow round into the face from the front (he faces +Z, the shot comes down -Z). */
const faceShot = (): DamageInfo => ({
  amount: WEAPONS.harrow.damage, type: 'bullet', point: new THREE.Vector3(0, 1.65, -5.85), dir: new THREE.Vector3(0, 0, -1), force: WEAPONS.harrow.force,
  source: 'harrow', region: 'head', bone: B.head,
});

it('shoots the actual knee off, exposes the limb and restores the same guards on reuse', () => {
  const { manager, e } = spawn('elite_trooper');
  const c = character('elite_trooper') as Character;
  const def = archetypeById('elite_trooper');
  const buf = readFileSync('public/assets/characters/elite_trooper.bin');
  const model = parseModel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const helmet = new THREE.Mesh();
  helmet.name = 'eliteHelmetTrooper';
  c.bones[B.head]!.add(helmet);
  c.rig.bones.forEach((b, i) => c.bones[i]!.position.fromArray(b.offset));
  const mesh = new THREE.SkinnedMesh(model.lods[0]);
  c.root.add(mesh);
  c.root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([...c.bones]));
  mesh.skeleton.update();
  Object.assign(c, { props: [{ object: helmet, bone: B.head }], mesh });
  Object.assign(c.anim, { setCarry: vi.fn() });
  const ctx = { render: { materials: { patch: <T>(m: T) => m } } } as unknown as Ctx;
  fitElite(ctx, c, def, { shell: model.eliteShell, make: () => null, sockets: () => ({}) });
  e.char = c;
  manager.fitPlates(e, e.def.plates!);
  const look = eliteLook(c)!;
  const knee = look.plates.get('kneeL')!.mesh;
  const shin = look.plates.get('shinL')!.mesh;
  const plate = e.plates.find(p => p.mesh === knee)!;
  const health = e.health, armor = e.armor, guardHp = plate.hp;
  c.root.updateMatrixWorld(true);
  const dir = new THREE.Vector3(0, 0, -1);
  const from = knee.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, -1);
  from.y -= 0.035; // Just below the joint, where the exposed skin belongs to the shin.
  const hit = { point: new THREE.Vector3(), normal: new THREE.Vector3() } as CapsuleHit;
  const fire = () => {
    expect(raySkin(mesh, c.rig, null, from, dir, 2, hit)).toBe(true);
    return rayKit(c.bones, c.rig, null, from, dir, hit.distance, hit, hit.bone);
  };
  expect(fire()).toBe(true);
  expect(hit.surface!.part).toBe(e.plates.indexOf(plate));
  const shot = { ...faceShot(), dir, point: hit.point, bone: hit.bone, region: hit.region, surface: hit.surface };
  manager.applyDamage(e, shot);
  expect(plate.hp).toBe(0);
  expect(e.health).toBe(health);
  expect(e.armor).toBeCloseTo(armor - guardHp);
  expect(shin.visible).toBe(true);
  expect(fire()).toBe(false);
  expect(hit.surface!.part).toBe(-1);
  expect(hit.bone).toBe(B.shinL);
  manager.applyDamage(e, { ...shot, surface: hit.surface, point: hit.point, bone: hit.bone, region: hit.region });
  expect(e.health).toBeLessThan(health);
  refitElite(c);
  manager.fitPlates(e, e.def.plates!);
  expect(e.armor).toBeCloseTo(armor);
  expect(look.plates.get('kneeL')!.mesh.parent).toBe(c.bones[B.shinL]);
});

describe('a bolt-on visor', () => {
  it('takes the first heavy round to the face, and the helmet the second', () => {
    const { manager, e } = spawn('elite_trooper');
    const helmet = e.plates.find(p => p.spec.regions.includes('head'))!;
    const visor = { spec: { ...helmet.spec, hp: 55 / e.maxHealth, over: true, facing: 'front' as const }, hp: 55, mesh: new THREE.Mesh(), worn: false };
    e.plates.push(visor);
    const health = e.health;
    manager.applyDamage(e, faceShot());
    expect(visor.hp).toBeLessThanOrEqual(0);
    expect(helmet.hp).toBeGreaterThan(0);
    expect(e.health).toBe(health);
    manager.applyDamage(e, faceShot());
    expect(helmet.hp).toBeLessThanOrEqual(0);
  });
});

describe('a fire coating', () => {
  const flame = (e: Enemy): DamageInfo => ({ amount: 40, type: 'fire', point: e.position.clone().setY(1), dir: new THREE.Vector3(0, 0, 1), force: 0, source: 'kiln' });
  it('sheds most of the flamethrower, and none of it once gone', () => {
    const plain = spawn('elite_smg');
    plain.manager.applyDamage(plain.e, flame(plain.e));
    const full = plain.e.maxHealth - plain.e.health;
    const coated = spawn('elite_smg');
    coated.e.burnRules = { cook: 0.2, bite: 0.25, contact: 0.2, spread: false };
    coated.manager.applyDamage(coated.e, flame(coated.e));
    expect(coated.e.maxHealth - coated.e.health).toBeCloseTo(full * 0.2);
  });
});
