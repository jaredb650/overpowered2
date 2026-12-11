/**
 * The knockdown from outside a hit (Implants v2: Hydraulic Arm, Blast Boots, Second Heart, Kinetic Plating, a hurled limb),
 * through the real damage model: a living man goes into gore's real knockdown, flung along the push, lies and rises; a man
 * already down takes the push on his body; a machine is not knocked.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import type { CharacterInstance, Ctx, RagdollOptions } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import { makeCtx } from '../sandbox/harness';
import { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), setHurt: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn() };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn() } as unknown as CharacterInstance;
}

function world() {
  const calls: { velocity?: THREE.Vector3; lie?: number; rise?: number; impulse?: THREE.Vector3 }[] = [];
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), downed: vi.fn(() => null),
    knockdown: vi.fn((_c: CharacterInstance, o: RagdollOptions & { lie?: number; rise?: number }) => {
      calls.push({ velocity: o.velocity?.clone(), lie: o.lie, rise: o.rise, impulse: o.impulses?.[0]?.impulse.clone() });
      return true;
    }),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), owns: () => false,
  };
  const player = { position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const spawn = (id: EnemyId): Enemy => manager.spawn(id, new THREE.Vector3(0, 0, -6))!;
  return { manager, spawn, calls };
}

describe('EnemyManager.knockdown', () => {
  it('puts a living man into the real downed state, thrown along the strike, with a lie and a rise to get up from', () => {
    const { manager, spawn, calls } = world();
    const e = spawn('gunner');
    const dir = new THREE.Vector3(0, 0, -1);
    expect(manager.knockdown(e, dir, 18)).toBe(true);
    expect(e.downed).toBe(true);
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.velocity!.z).toBeLessThan(-8);
    expect(Math.abs(c.velocity!.x)).toBeLessThan(0.01);
    expect(c.velocity!.y).toBeGreaterThan(1);
    expect(c.lie!).toBeGreaterThan(0);
    expect(c.rise!).toBeGreaterThan(0);
  });

  it('a man already down takes the push on his body instead', () => {
    const { manager, spawn, calls } = world();
    const e = spawn('gunner');
    manager.knockdown(e, new THREE.Vector3(0, 0, -1), 18);
    expect(manager.knockdown(e, new THREE.Vector3(0, 0, -1), 18)).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.velocity).toBeUndefined();
    expect(calls[1]!.impulse!.z).toBeLessThan(0);
    expect(calls[1]!.impulse!.y).toBeGreaterThan(0);
  });

  it('does not knock a machine, a dead man, or a guest\'s copy', () => {
    const { manager, spawn, calls } = world();
    expect(manager.knockdown(spawn('drone'), new THREE.Vector3(0, 0, -1), 18)).toBe(false);
    const dead = spawn('gunner');
    dead.alive = false;
    expect(manager.knockdown(dead, new THREE.Vector3(0, 0, -1), 18)).toBe(false);
    expect(calls).toHaveLength(0);
    const guest = spawn('gunner');
    (manager as unknown as { ctx: { coop: unknown } }).ctx.coop = { world: {}, hosting: false };
    expect(manager.knockdown(guest, new THREE.Vector3(0, 0, -1), 18)).toBe(false);
  });
});
