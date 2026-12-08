/**
 * The survival side's two changes to the shared damage model, through the real one: a bolt-on visor (`PlateSpec.over`) is
 * met before the helmet under it, and a fire coating (`Enemy.burnRules`) sheds most of a flame.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { HumanoidBone as B } from '../../../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../core/contracts';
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
