/**
 * A hard stagger where the player can see it, through the real damage model (gore and the animator are counted, not run):
 * the stagger goes on the animator, gore takes the body in it, and the hit's flinch and hand to the wound are handed to gore
 * with it (`KnockdownOptions.react`) for the animation the body follows. Never the flinch on the animator first: the frame
 * gore takes the body reads the animation's speed (`measureAnimVelocity`), and a flinch's first step read as speed threw
 * about half of the hard staggers off their feet (gore.md, "On its feet: the animation under the body again"). The physics
 * side is `src/gore/stand.test.ts`, "a hit taken on its feet".
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import type { EnemyId } from '../core/gameplay';
import type { KnockdownOptions } from '../gore/muscles';
import { makeCtx } from '../sandbox/harness';
import { WEAPONS } from '../weapons/data';
import { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';
import type { ReactionLevel } from './reactions';

/** The reaction every hit here gets, whatever the dice say. */
const told: { level: ReactionLevel; strength: number } = { level: 'stagger', strength: 0.6 };
vi.mock('./reactions', async importOriginal => {
  const real = await importOriginal<typeof import('./reactions')>();
  return {
    ...real,
    chooseReaction: (...args: Parameters<typeof real.chooseReaction>) => {
      const r = real.chooseReaction(...args);
      r.level = told.level;
      r.strength = told.strength;
      r.tripped = false;
      r.knockout = false;
      return r;
    },
  };
});

type Anim = Record<'flinch' | 'stumble' | 'play' | 'daze' | 'guard' | 'holdWound' | 'setHurt' | 'getUp' | 'setLocomotion' | 'update' | 'sway', ReturnType<typeof vi.fn>>;

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim: Anim = {
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), setHurt: vi.fn(), getUp: vi.fn(),
    setLocomotion: vi.fn(), update: vi.fn(), sway: vi.fn(),
  };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn() } as unknown as CharacterInstance;
}

/** What gore was handed at each knockdown, copied: the damage model fills one options object for all of them. */
interface Taken { stumble: boolean; budget: number | undefined; react: KnockdownOptions['react'] | undefined; flinch: number; hold: number; guard: number }

function world(takes: boolean) {
  const player = { position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const taken: Taken[] = [];
  const knockdown = vi.fn((_c: CharacterInstance, o?: KnockdownOptions) => {
    const r = o?.react;
    taken.push({ stumble: o?.stumble !== undefined, budget: o?.stumble?.budget, react: r, flinch: r?.flinch ?? 0, hold: r?.hold ?? 0, guard: r?.guard ?? 0 });
    return takes;
  });
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown, downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false,
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const spawn = (id: EnemyId, dist = 6): Enemy => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, -dist))!;
    e.dist = dist;
    e.inView = true;
    e.lod = 0;
    return e;
  };
  return { manager, spawn, knockdown, taken };
}

const anim = (e: Enemy) => e.char.anim as unknown as Anim;
const order = (f: ReturnType<typeof vi.fn>) => f.mock.invocationCallOrder[0] ?? Infinity;
/** A round to the chest; nothing in it kills a fresh Gunner. */
const round = (): DamageInfo => {
  const def = WEAPONS.rivet;
  return { amount: 12, type: 'bullet', point: new THREE.Vector3(0.1, 1.2, -5.8), dir: new THREE.Vector3(0, 0, -1), force: def.force, source: 'rivet', region: 'chest', bone: B.chest };
};

beforeEach(() => {
  told.level = 'stagger';
  told.strength = 0.6;
  DevFlags.balancer = false;
});
afterEach(() => {
  vi.restoreAllMocks();
  DevFlags.balancer = false;
  DevFlags.physAi = true;
});

describe('a hard stagger on its feet: the body is taken first, then the flinch', () => {
  it('stumble on the animator, then gore takes the body with the flinch and the hand handed over; nothing on the animator first', () => {
    const { manager, spawn, knockdown, taken } = world(true);
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    expect(knockdown).toHaveBeenCalledTimes(1);
    const t = taken[0]!;
    expect(t.stumble).toBe(true);
    expect(t.budget).toBeGreaterThan(0);
    // The flinch the animation was not given is gore's to give it, with the hand to the wound.
    expect(t.react).toBeDefined();
    expect(t.flinch).toBeGreaterThan(0.5);
    expect(t.hold).toBeGreaterThan(0);
    expect(t.guard).toBe(0);
    expect(t.react!.bone).toBe(B.chest);
    // The snap: any flinch, sway or hand on the animator before gore takes the body is read as the body's speed.
    expect(anim(e).flinch).not.toHaveBeenCalled();
    expect(anim(e).sway).not.toHaveBeenCalled();
    expect(anim(e).holdWound).not.toHaveBeenCalled();
    // The stagger is on the animator before gore takes the body: it is what the body follows.
    expect(anim(e).stumble).toHaveBeenCalledTimes(1);
    expect(order(anim(e).stumble)).toBeLessThan(order(knockdown));
    expect(e.downed).toBe(true);
  });

  it('a fall it cannot catch goes the same way: no budget, the flinch handed over', () => {
    told.level = 'fall';
    told.strength = 0.8;
    const { manager, spawn, knockdown, taken } = world(true);
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    expect(knockdown).toHaveBeenCalledTimes(1);
    expect(taken[0]!.stumble).toBe(true);
    expect(taken[0]!.budget).toBeUndefined();
    expect(taken[0]!.flinch).toBeGreaterThan(0.5);
    expect(anim(e).flinch).not.toHaveBeenCalled();
    expect(order(anim(e).stumble)).toBeLessThan(order(knockdown));
  });

  it('refused by gore, the whole reaction is the animation\'s, after the attempt', () => {
    const { manager, spawn, knockdown } = world(false);
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    expect(knockdown).toHaveBeenCalledTimes(1);
    expect(anim(e).flinch).toHaveBeenCalledTimes(1);
    expect(anim(e).holdWound).toHaveBeenCalledTimes(1);
    expect(order(knockdown)).toBeLessThan(order(anim(e).flinch));
    expect(e.downed).toBe(false);
  });

  it('out of sight it is the animation\'s alone, flinch and all, as before', () => {
    const { manager, spawn, knockdown } = world(true);
    const e = spawn('gunner');
    e.inView = false;
    manager.applyDamage(e, round());
    expect(knockdown).not.toHaveBeenCalled();
    expect(anim(e).flinch).toHaveBeenCalledTimes(1);
    expect(anim(e).stumble).toHaveBeenCalledTimes(1);
  });

  it('a lighter stagger is never taken: the flinch is the animation\'s', () => {
    told.strength = 0.2;
    const { manager, spawn, knockdown } = world(true);
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    expect(knockdown).not.toHaveBeenCalled();
    expect(anim(e).flinch).toHaveBeenCalledTimes(1);
  });

  it('going faster than it can catch (shot along its walk), it staggers on its animation', () => {
    // Before stage 4a (`?physai=0`): the animation it followed drifted off at the reel alone, and past 5 m/s it lost its feet.
    DevFlags.physAi = false;
    const { manager, spawn, knockdown } = world(true);
    const e = spawn('gunner');
    e.velocity.set(0, 0, -3);
    manager.applyDamage(e, round());
    expect(knockdown).not.toHaveBeenCalled();
    expect(anim(e).flinch).toHaveBeenCalledTimes(1);
  });

  it('with its AI still running it (stage 4a) the same walk is taken, and only past 9 m/s is it the animation\'s', () => {
    const { manager, spawn, knockdown, taken } = world(true);
    const e = spawn('gunner');
    e.velocity.set(0, 0, -3);
    manager.applyDamage(e, round());
    expect(knockdown).toHaveBeenCalledTimes(1);
    expect(taken[0]!.budget).toBeGreaterThan(0);
    expect(anim(e).flinch).not.toHaveBeenCalled();
    const fast = world(true);
    const f = fast.spawn('gunner');
    f.velocity.set(0, 0, -7);
    fast.manager.applyDamage(f, round());
    expect(fast.knockdown).not.toHaveBeenCalled();
    expect(anim(f).flinch).toHaveBeenCalledTimes(1);
  });

  it('under the balancer (`?balancer=1`) gore takes it before the animator hears of the hit, with nothing handed over', () => {
    DevFlags.balancer = true;
    const { manager, spawn, knockdown, taken } = world(true);
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    expect(knockdown).toHaveBeenCalledTimes(1);
    expect(taken[0]!.react).toBeUndefined();
    expect(anim(e).flinch).not.toHaveBeenCalled();
    expect(anim(e).stumble).not.toHaveBeenCalled();
  });
});
