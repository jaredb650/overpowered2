/**
 * Still fighting on its muscles (gore overhaul 2, stage 4a), through the real enemy manager, damage model, movement and
 * attack code, with gore counted, not run: a hard stagger where the player can see it puts the body on gore's muscles
 * *led*, and the enemy goes on thinking, moving, aiming and shooting while gore has its bones. What its body's strength
 * lets it do, who is the truth when it loses its feet, and what it hands back. The physics side is `src/gore/led.test.ts`.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import type { EnemyId } from '../core/gameplay';
import type { KnockdownOptions } from '../gore/muscles';
import { StandTuning } from '../gore/stand';
import { makeCtx } from '../sandbox/harness';
import { WEAPONS } from '../weapons/data';
import { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';
import { SLASH_STAND_COST, SLASH_STAND_FORCE } from './damage';
import type { ReactionLevel } from './reactions';
import { AlwaysOnTuning, pickNearest, type Candidate } from './alwaysOn';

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

/** A canvas context nothing looks at: every call on it gives another. */
const paint = (): unknown => new Proxy(function () {}, { get: () => paint(), apply: () => paint(), set: () => true });

type Anim = Record<'flinch' | 'stumble' | 'play' | 'daze' | 'guard' | 'holdWound' | 'setHurt' | 'getUp' | 'setLocomotion' | 'update' | 'sway', ReturnType<typeof vi.fn>>;

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim: Anim = {
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(() => 0.3), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), setHurt: vi.fn(), getUp: vi.fn(),
    setLocomotion: vi.fn(), update: vi.fn(), sway: vi.fn(),
  };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), setFrost: vi.fn() } as unknown as CharacterInstance;
}

/** Gore's side of one body it has: on its feet and led, off its feet, or not gore's at all. */
interface Body { center: THREE.Vector3; standing: boolean; led: boolean; strength: number; gap: number }

interface Call { stumble: KnockdownOptions['stumble']; cost: number | undefined; react: boolean; impulses: number; impulseForce: number; topple: boolean }

function world() {
  const player = { position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0, takeDamage: vi.fn(), applyImpulse: vi.fn() };
  // Open flat ground with the player in the middle of it: every way leads to them.
  const nav = {
    groundHeight: () => 0,
    flowDirection: (p: THREE.Vector3, out: THREE.Vector3) => { out.set(-p.x, 0, -p.z).normalize(); return true; },
    pathDistance: (p: THREE.Vector3) => Math.hypot(p.x, p.z),
    nearest: (p: THREE.Vector3, _max: number, out: THREE.Vector3) => { out.copy(p); return true; },
    linkAhead: () => 'walk',
  };
  const bodies = new Map<CharacterInstance, Body>();
  const calls: Call[] = [];
  const steered: { at: THREE.Vector3; yaw: number; reeling: boolean }[] = [];
  // As gore does it: a stumble with a budget and `led` is a body its owner goes on running; on one it already has led, a
  // stumble with no budget or a plain knockdown takes it off its feet, and anything else is a further hit.
  const knockdown = vi.fn((c: CharacterInstance, o?: KnockdownOptions) => {
    calls.push({
      stumble: o?.stumble ? { ...o.stumble } : undefined,
      cost: o?.cost,
      react: o?.react !== undefined,
      impulses: o?.impulses?.length ?? 0,
      impulseForce: o?.impulses?.[0]?.impulse.length() ?? 0,
      topple: o?.topple !== undefined,
    });
    const has = bodies.get(c);
    if (has) {
      if (has.led && ((o?.stumble && o.stumble.budget === undefined) || (!o?.stumble && o?.cost === undefined))) {
        has.led = false;
        has.strength = 0;
        has.standing = o?.stumble !== undefined;
      }
      return true;
    }
    const led = o?.stumble?.led === true && o.stumble.budget !== undefined;
    bodies.set(c, { center: new THREE.Vector3(0, 1, 0), standing: o?.stumble !== undefined, led, strength: led ? o!.stumble!.budget! : 0, gap: 0 });
    return true;
  });
  const back = new Map<CharacterInstance, 'stand' | 'clip'>();
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown, downed: vi.fn((c: CharacterInstance) => bodies.get(c) ?? null),
    handedBack: vi.fn((c: CharacterInstance) => back.get(c) ?? null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(),
    vaporize: vi.fn(), owns: () => false,
    steer: vi.fn((_c: CharacterInstance, at: THREE.Vector3, yaw: number, reeling: boolean) => { steered.push({ at: at.clone(), yaw, reeling }); }),
    giveBack: vi.fn((c: CharacterInstance) => {
      if (!bodies.get(c)?.led) return false;
      bodies.delete(c);
      back.set(c, 'stand');
      return true;
    }),
    present: vi.fn((c: CharacterInstance) => bodies.get(c)?.led === true), unpresent: vi.fn(),
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    world: { nav, objects: { padAt: () => false } } as unknown as Ctx['world'],
  });
  const shots = vi.fn();
  // Counted, with everything else an attack asks of combat (a muzzle flash, a ray, a blast) answered by nothing.
  (ctx as { combat: unknown }).combat = new Proxy({ spawnProjectile: shots } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (() => null) });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  manager.init(ctx);
  const spawn = (id: EnemyId, dist = 12): Enemy => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, -dist))!;
    e.dist = dist;
    e.inView = true;
    e.lod = 0;
    e.hasLos = true;
    return e;
  };
  const frames = (n: number, each?: (f: number) => void) => {
    for (let f = 0; f < n; f++) {
      ctx.time.tick(1 / 60);
      manager.update();
      each?.(f);
    }
  };
  /** Gore hands the body back on its feet: it is nobody's ragdoll any more, and the root is where gore was told it stands. */
  const handBack = (e: Enemy) => {
    bodies.delete(e.char);
    back.set(e.char, 'stand');
    e.char.root.position.copy(e.position);
  };
  return { manager, spawn, knockdown, gore, bodies, calls, steered, frames, handBack, ctx, shots };
}

const anim = (e: Enemy) => e.char.anim as unknown as Anim;
/** A round to the chest; nothing in it kills a fresh Gunner. */
const round = (amount = 12): DamageInfo => {
  const def = WEAPONS.rivet;
  return { amount, type: 'bullet', point: new THREE.Vector3(0.1, 1.2, -11.8), dir: new THREE.Vector3(0, 0, -1), force: def.force, source: 'rivet', region: 'chest', bone: B.chest };
};

beforeEach(() => {
  told.level = 'stagger';
  told.strength = 0.6;
  // Today's body, which co-op still has.
  DevFlags.recovery = 'today';
  DevFlags.physAi = true;
  // Stage 4a's own rules: no body is on its muscles but for a hard stagger. Stage 4b's nearest few are below.
  AlwaysOnTuning.count = 0;
  // The warnings an attack draws (laser sights, muzzle glints) paint their sprites on a canvas at `init`.
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => paint() }) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  DevFlags.balancer = false;
  DevFlags.physAi = true;
});

describe('a hard stagger where it is seen: on its muscles, and still in the fight', () => {
  it('gore takes the body led, and the enemy is not downed: its stagger, its reel and its place stay the AI\'s', () => {
    const { manager, spawn, calls, bodies } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    expect(calls).toHaveLength(1);
    expect(calls[0]!.stumble?.led).toBe(true);
    expect(calls[0]!.stumble?.told).toBe(false);
    expect(calls[0]!.stumble?.budget).toBeGreaterThan(0);
    expect(bodies.get(e.char)?.led).toBe(true);
    expect(e.physical).toBe(true);
    expect(e.downed).toBe(false);
    expect(e.airborne).toBe(false);
    // As a stagger the animation plays: it reels, and nothing of its motion was zeroed.
    expect(e.stagger).toBeGreaterThan(0.4);
    expect(Math.hypot(e.reel.x, e.reel.z)).toBeGreaterThan(1);
    expect(anim(e).stumble).toHaveBeenCalledTimes(1);
  });

  it('with `?physai=0` it is as before: gore has it and the enemy is downed, out of the fight', () => {
    DevFlags.physAi = false;
    const { manager, spawn, calls } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    expect(calls[0]!.stumble?.led).toBe(false);
    expect(e.physical).toBe(false);
    expect(e.downed).toBe(true);
    expect(e.stagger).toBe(0);
  });

  it('the AI keeps running: gore is told where it stands each frame, nothing places the root or runs the animator, and it moves, aims and fires', () => {
    const { manager, spawn, frames, steered, bodies, gore, shots } = world();
    const e = spawn('gunner');
    const root = e.char.root;
    frames(2);
    manager.applyDamage(e, round());
    expect(e.physical).toBe(true);
    // Gore has the root (the ragdoll puts it at the hips): a mark the manager must not write over.
    root.position.set(77, 7, 77);
    const updates = anim(e).update.mock.calls.length;
    const loco = anim(e).setLocomotion.mock.calls.length;
    const from = e.position.clone();
    let reeled = 0;
    let attacked = false;
    let walked = 0;
    frames(60 * 5, f => {
      // Its strength comes back as gore's would: full a second and a half in.
      bodies.get(e.char)!.strength = Math.min(1, 0.6 + f / 90 * 0.4);
      if (e.stagger > 0) reeled++;
      else walked += Math.hypot(e.velocity.x, e.velocity.z) / 60;
      if (e.attack) attacked = true;
    });
    const fired = shots.mock.calls.length;
    expect(e.physical).toBe(true);
    expect(e.downed).toBe(false);
    // Told every frame, with the AI's own place and yaw, and that it reels while the stagger lasts.
    expect(steered.length).toBe(60 * 5);
    expect(steered[0]!.reeling).toBe(true);
    expect(steered[steered.length - 1]!.reeling).toBe(false);
    expect(steered[steered.length - 1]!.at.distanceTo(e.position)).toBeLessThan(1e-6);
    expect(steered[steered.length - 1]!.yaw).toBe(e.yaw);
    expect(reeled).toBeGreaterThan(20);
    // The root and the animator are gore's.
    expect(root.position.x).toBe(77);
    expect(anim(e).update.mock.calls.length).toBe(updates);
    expect(anim(e).setLocomotion.mock.calls.length).toBe(loco + 60 * 5);
    // And it fought: it thought, attacked and fired, and it moved from where it was hit.
    expect(attacked).toBe(true);
    expect(fired).toBeGreaterThan(0);
    expect(e.position.distanceTo(from)).toBeGreaterThan(0.3);
    expect(walked + reeled).toBeGreaterThan(0);
    expect(gore.giveBack).not.toHaveBeenCalled();
  });
});

describe('what its strength lets it do', () => {
  it('under 0.5 it starts no attack and one under way stops; from 0.5 it attacks again', () => {
    const { manager, spawn, frames, bodies, shots: fired } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    const body = bodies.get(e.char)!;
    const shots = () => fired.mock.calls.length;
    // Strong: it attacks.
    body.strength = 1;
    let attacked = false;
    frames(60 * 4, () => { attacked ||= e.attack !== null; });
    expect(attacked).toBe(true);
    // Knocked loose under 0.5, in the middle of whatever it was at: the attack ends on that frame, and none starts.
    body.strength = StandTuning.aimFrom - 0.05;
    frames(1);
    expect(e.attack === null || e.attackPhase === 'recover').toBe(true);
    const before = shots();
    let started = false;
    frames(60 * 4, () => { started ||= e.attack !== null && e.attackPhase !== 'recover'; });
    expect(started).toBe(false);
    expect(shots()).toBe(before);
    expect(e.bodyStrength).toBeCloseTo(StandTuning.aimFrom - 0.05, 5);
    // And as loose as it is, so wide it would fire.
    expect(e.shaken).toBeGreaterThan(0.5);
    // Its strength back: it fires again.
    body.strength = 1;
    frames(60 * 4);
    expect(shots()).toBeGreaterThan(before);
  });

  it('under 0.3 it does not move on purpose; at 0.45 it walks at half its pace; from 0.6 at all of it', () => {
    const speedAt = (strength: number): number => {
      const { manager, spawn, frames, bodies } = world();
      const e = spawn('husk', 30);
      manager.applyDamage(e, round(6));
      expect(e.physical).toBe(true);
      bodies.get(e.char)!.strength = strength;
      // Out of its stagger and its reel, and long enough to be up to speed.
      frames(60 * 4);
      let speed = 0;
      frames(60, () => { speed = Math.max(speed, Math.hypot(e.velocity.x, e.velocity.z)); });
      return speed;
    };
    const full = speedAt(1);
    expect(full).toBeGreaterThan(1.5);
    // Within a twentieth: each body's gait has its own small luck in it.
    expect(Math.abs(speedAt(StandTuning.moveFull) - full)).toBeLessThan(full * 0.05);
    expect(speedAt(StandTuning.moveFrom - 0.02)).toBeLessThan(0.05);
    const half = speedAt((StandTuning.moveFrom + StandTuning.moveFull) / 2);
    expect(half).toBeGreaterThan(full * 0.35);
    expect(half).toBeLessThan(full * 0.65);
  });
});

describe('hit again while it is on its muscles', () => {
  it('preserves the angle of a descending shot when the feet reel horizontally', () => {
    for (const balancer of [false, true]) for (const pitch of [0.8, 1]) {
      DevFlags.balancer = balancer;
      const { manager, spawn, knockdown } = world();
      const e = spawn('gunner');
      const d = round();
      d.dir.set(0, -pitch, -Math.sqrt(1 - pitch * pitch));
      manager.applyDamage(e, d);
      const impulse = knockdown.mock.calls[0]![1]!.impulses![0]!.impulse;
      expect(impulse.clone().normalize().distanceTo(d.dir)).toBeLessThan(1e-6);
    }
  });

  it('ends the previous rise when a second knockdown takes over', () => {
    const { manager, spawn } = world();
    const e = spawn('gunner');
    e.rising = 0.7;
    expect(manager.knockdown(e, new THREE.Vector3(0, 0, -1), 8)).toBe(true);
    expect(e.downed).toBe(true);
    expect(e.rising).toBe(0);
  });

  it('honours a get-up handed back between the last physics step and a follow-up hit', () => {
    const { manager, spawn, bodies, gore } = world();
    const e = spawn('gunner');
    told.level = 'felled';
    manager.applyDamage(e, round());
    expect(e.downed).toBe(true);
    bodies.delete(e.char);
    gore.handedBack.mockReturnValue('clip');
    e.char.root.position.set(3, 0, -10);
    e.char.root.rotation.set(0, 2.4, 0);
    told.level = 'flinch';
    manager.applyDamage(e, round(3));
    expect(e.downed).toBe(false);
    expect(e.airborne).toBe(false);
    expect(e.rising).toBeGreaterThan(0);
    expect(e.position.x).toBe(3);
    expect(e.yaw).toBeCloseTo(2.4);
    expect(e.push.length()).toBe(0);
    expect(anim(e).flinch).toHaveBeenCalledOnce();
  });

  it('a light round lands on the body with its cost and its flinch for the animation; nothing on the animator, nothing zeroed', () => {
    const { manager, spawn, calls } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    told.level = 'flinch';
    const stagger = e.stagger;
    manager.applyDamage(e, round(8));
    expect(calls).toHaveLength(2);
    expect(calls[1]!.stumble).toBeUndefined();
    expect(calls[1]!.cost).toBeCloseTo(8 / e.maxHealth, 5);
    expect(calls[1]!.react).toBe(true);
    expect(calls[1]!.impulses).toBe(1);
    expect(anim(e).flinch).not.toHaveBeenCalled();
    expect(anim(e).sway).not.toHaveBeenCalled();
    expect(e.physical).toBe(true);
    expect(e.downed).toBe(false);
    expect(e.stagger).toBe(stagger);
  });

  it('a non-lethal blade slash on a standing physical body scales impulse and balance cost so it stays on its feet', () => {
    const { manager, spawn, calls } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    told.level = 'stagger';
    told.strength = 0.45;
    e.reactAt = 0;
    const slash: DamageInfo = {
      amount: 40, type: 'slash', point: new THREE.Vector3(0.1, 1.2, -11.8), dir: new THREE.Vector3(0, 0, -1),
      force: 60, source: 'sword', region: 'chest', bone: B.chest,
    };
    manager.applyDamage(e, slash);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.stumble?.led).toBe(true);
    expect(calls[1]!.cost).toBeCloseTo((40 / e.maxHealth) * SLASH_STAND_COST, 5);
    expect(calls[1]!.impulseForce).toBeCloseTo(60 * SLASH_STAND_FORCE, 5);
    expect(e.physical).toBe(true);
    expect(e.downed).toBe(false);
  });

  it('a further hard stagger: it reels again where it stands, with no more to catch it with than a fresh body', () => {
    const { manager, spawn, calls, gore } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    e.stagger = 0;
    e.reactAt = 0;
    told.strength = 0.8;
    manager.applyDamage(e, round());
    expect(calls).toHaveLength(2);
    expect(calls[1]!.stumble?.led).toBe(true);
    expect(calls[1]!.stumble!.budget).toBeLessThan(calls[0]!.stumble!.budget!);
    expect(e.stagger).toBeGreaterThan(0.8);
    expect(e.physical).toBe(true);
    // The stumble reads the root's yaw, which the ragdoll has: it is put where the animation stands for the call.
    expect(anim(e).stumble).toHaveBeenCalledTimes(2);
    expect(gore.present).toHaveBeenCalledTimes(1);
    expect(gore.unpresent).toHaveBeenCalledTimes(1);
  });

  it('the same knockback gets a quick recovery for a graze and a slow one for a painful hit', () => {
    told.level = 'felled';
    const { manager, spawn, knockdown } = world();
    const recover = (amount: number) => {
      const e = spawn('gunner');
      manager.applyDamage(e, round(amount));
      expect(e.downed).toBe(true);
      const o = knockdown.mock.calls.at(-1)![1]!;
      expect(e.riseSeconds).toBe(o.rise);
      return { rise: o.rise!, hurt: o.hurt!, lie: o.lie!, daze: e.dazeSeconds };
    };
    const light = recover(4);
    const heavy = recover(48);
    expect(light.hurt).toBeLessThan(0.2);
    expect(light.rise).toBeLessThan(1);
    expect(light.lie).toBeLessThan(heavy.lie);
    expect(light.daze).toBeLessThan(heavy.daze);
    expect(heavy.rise).toBeGreaterThan(2 * light.rise);
    expect(heavy.hurt).toBeGreaterThan(0.8);
  });

  it('a hit that fells it takes it off its feet: downed, on the same body', () => {
    const { manager, spawn, calls, bodies } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    told.level = 'felled';
    e.reactAt = 0;
    manager.applyDamage(e, round());
    expect(calls).toHaveLength(2);
    expect(calls[1]!.stumble).toBeUndefined();
    expect(calls[1]!.cost).toBeUndefined();
    expect(calls[1]!.topple).toBe(true);
    expect(bodies.get(e.char)!.led).toBe(false);
    expect(e.physical).toBe(false);
    expect(e.downed).toBe(true);
  });

  it('a fall it will not catch: the stand becomes the fall, and it is downed from that frame', () => {
    const { manager, spawn, calls } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    told.level = 'fall';
    told.strength = 0.8;
    e.reactAt = 0;
    manager.applyDamage(e, round());
    expect(calls).toHaveLength(2);
    expect(calls[1]!.stumble).toBeDefined();
    expect(calls[1]!.stumble!.budget).toBeUndefined();
    expect(e.physical).toBe(false);
    expect(e.downed).toBe(true);
  });
});

describe('who is the truth', () => {
  it('its strength gone (gore says it is off its feet): the body is the truth, and it is down like any knockdown', () => {
    const { manager, spawn, frames, bodies } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    frames(10);
    expect(e.physical).toBe(true);
    const body = bodies.get(e.char)!;
    // Gore's body lost its feet half a metre from where the AI has the enemy.
    body.led = false;
    body.standing = false;
    body.strength = 0;
    body.center.set(e.position.x + 0.5, 0.3, e.position.z);
    const x = e.position.x;
    frames(1);
    expect(e.physical).toBe(false);
    expect(e.downed).toBe(true);
    expect(e.attack).toBeNull();
    // From here its place is the body's.
    expect(e.position.x).toBeCloseTo(x + 0.5, 5);
    expect(e.velocity.lengthSq()).toBe(0);
  });

  it('handed back by gore, it is plain animation again where the AI has it, mid-stride: no stagger added, nothing to get up from', () => {
    const { manager, spawn, frames, bodies, handBack } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    frames(90, () => { bodies.get(e.char)!.strength = 1; });
    expect(e.physical).toBe(true);
    const at = e.position.clone();
    const updates = anim(e).update.mock.calls.length;
    handBack(e);
    frames(1);
    expect(e.physical).toBe(false);
    expect(e.downed).toBe(false);
    expect(e.bodyStrength).toBe(1);
    expect(e.rising).toBeLessThanOrEqual(0);
    expect(e.stagger).toBeLessThanOrEqual(0);
    // No teleport: it carried on from where the AI had it, at most a frame's walk on.
    expect(e.position.distanceTo(at)).toBeLessThan(0.15);
    expect(e.char.root.position.distanceTo(e.position)).toBeLessThan(1e-6);
    // And the manager runs its animator again.
    expect(anim(e).update.mock.calls.length).toBe(updates + 1);
  });

  it('what a body on its muscles cannot follow, it is given back for: frozen, in the air, or out of sight', () => {
    for (const how of ['frozen', 'airborne', 'far'] as const) {
      const { manager, spawn, frames, gore } = world();
      const e = spawn('gunner');
      manager.applyDamage(e, round());
      frames(5);
      expect(e.physical, how).toBe(true);
      if (how === 'frozen') e.frozen = 2;
      else if (how === 'airborne') e.airborne = true;
      else e.lod = 2;
      frames(1);
      expect(gore.giveBack, how).toHaveBeenCalledTimes(1);
      expect(e.physical, how).toBe(false);
      expect(e.downed, how).toBe(false);
    }
  });

  it('a rapid follow-up on a living body needs a separate bullet, and a pause ends the burst', () => {
    const { manager, spawn, knockdown, frames } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    told.level = 'flinch';
    const hit = (gap: number, type: 'bullet' | 'pellet') => {
      frames(gap);
      knockdown.mockClear();
      manager.applyDamage(e, { ...round(4), type });
      return knockdown.mock.calls[0]![1]!.react!.burst;
    };
    expect(hit(0, 'bullet')).toBe(false);
    expect(hit(4, 'bullet')).toBe(true);
    expect(hit(6, 'pellet')).toBe(false);
    expect(hit(6, 'bullet')).toBe(false);
  });

  it('killed on its muscles, it dies on its feet from the reaction it was in', () => {
    const { manager, spawn, gore, frames } = world();
    const e = spawn('gunner');
    manager.applyDamage(e, round());
    expect(e.physical).toBe(true);
    frames(5);
    manager.applyDamage(e, round(e.health + 5));
    expect(e.alive).toBe(false);
    expect(gore.collapse).toHaveBeenCalledTimes(1);
    expect(gore.collapse.mock.calls[0]![1].burst).toBe(true);
    expect(gore.ragdoll).not.toHaveBeenCalled();
  });
});

describe('a co-op guest\'s copy', () => {
  it('drawing its own hit, the copy is taken led and told: only the host\'s word takes it off its feet', () => {
    const { manager, spawn, calls } = world();
    const e = spawn('gunner');
    manager.predictDamage(e, round());
    expect(calls).toHaveLength(1);
    expect(calls[0]!.stumble?.led).toBe(true);
    expect(calls[0]!.stumble?.told).toBe(true);
    expect(e.physical).toBe(true);
    expect(e.downed).toBe(false);
  });
});

describe('always on, the nearest few (gore overhaul 2, stage 4b)', () => {
  const rows = (dists: number[], held: number[] = []): Candidate[] => dists.map((dist, i) => ({ dist, held: held.includes(i) }));

  it('picks the nearest, with one already held kept against a newcomer that is not `margin` nearer', () => {
    const out: number[] = [];
    expect(pickNearest(rows([9, 3, 12, 5, 7]), 3, 1.5, out)).toBe(3);
    expect(out).toEqual([1, 3, 4]);
    // The one at 7.5 already held keeps its place against a newcomer at 7: it counts as 6.
    pickNearest(rows([3, 5, 7.5, 7], [2]), 3, 1.5, out);
    expect(out).toEqual([0, 1, 2]);
    // A newcomer more than the margin nearer takes it.
    pickNearest(rows([3, 5, 9, 7], [2]), 3, 1.5, out);
    expect(out).toEqual([0, 1, 3]);
    expect(pickNearest(rows([1, 2]), 0, 1.5, out)).toBe(0);
    expect(pickNearest(rows([1, 2]), 4, 1.5, out)).toBe(2);
  });

  it('moves the navigation anchor with the physical catch and steers from the new position', () => {
    AlwaysOnTuning.count = 1;
    const { ctx, spawn, frames, steered } = world();
    const e = spawn('gunner', 7);
    frames(1);
    expect(e.physical).toBe(true);
    e.stagger = 0.2;
    e.velocity.set(0, 0, 0);
    const x = e.position.x;
    const travel = vi.fn((_c: CharacterInstance, dt: number, _px: number, _pz: number, step: THREE.Vector3) => {
      step.x += 0.6 * dt;
    });
    ctx.gore.stanceTravel = travel;
    frames(6);
    expect(travel).toHaveBeenCalledTimes(6);
    expect(e.position.x - x).toBeCloseTo(0.06, 5);
    expect(steered.at(-1)!.at.x).toBeCloseTo(e.position.x, 5);
    ctx.gore.stanceTravel = () => {};
    frames(3);
    expect(e.position.x - x).toBeCloseTo(0.06, 5);
  });

  it('the nearest N in view within 15 m are taken with no hit, at full strength, kept for good; the rest stay on their animation', () => {
    AlwaysOnTuning.count = 3;
    const { manager, spawn, calls, bodies, frames } = world();
    const es = [4, 7, 10, 13, 16.5].map(d => spawn('gunner', d));
    frames(1);
    const taken = calls.filter(c => c.stumble?.keep);
    expect(taken).toHaveLength(3);
    for (const c of taken) {
      expect(c.stumble).toMatchObject({ budget: 1, led: true, keep: true, told: false });
      expect(c.impulses).toBe(0);
    }
    expect(es.map(e => e.physical)).toEqual([true, true, true, false, false]);
    expect(es.slice(0, 3).every(e => bodies.get(e.char)?.strength === 1 && e.bodyStrength === 1 && !e.downed)).toBe(true);
    // Its AI goes on: the ones on their bodies are steered, the others still animate themselves.
    frames(30);
    expect(es.slice(0, 3).every(e => e.physical)).toBe(true);
    expect(anim(es[3]!).update).toHaveBeenCalled();
    expect(manager.alwaysOn.held.size).toBe(3);
  });

  it('one that leaves the few at full strength is handed back on that frame (where it looks as its animation does), and a newcomer taken', () => {
    AlwaysOnTuning.count = 2;
    const { manager, spawn, gore, frames } = world();
    const a = spawn('gunner', 5);
    const b = spawn('gunner', 9);
    const c = spawn('gunner', 13);
    frames(1);
    expect([a.physical, b.physical, c.physical]).toEqual([true, true, false]);
    AlwaysOnTuning.count = 1;
    frames(1);
    expect(gore.giveBack).toHaveBeenCalledWith(b.char);
    expect(b.physical).toBe(false);
    expect(b.bodyStrength).toBe(1);
    expect(a.physical).toBe(true);
    expect(manager.alwaysOn.held.has(b)).toBe(false);
    // Off: every one is let go.
    AlwaysOnTuning.count = 0;
    frames(1);
    expect(a.physical).toBe(false);
    expect(manager.alwaysOn.held.size).toBe(0);
  });

  it('not taken out of view, in the air, frozen, mid-stagger or with a leg gone; kept out of view for a second, then let go', () => {
    AlwaysOnTuning.count = 4;
    const { manager, spawn, frames, ctx } = world();
    const seen = spawn('gunner', 5);
    const away = spawn('gunner', 6);
    const air = spawn('gunner', 7);
    const ice = spawn('gunner', 8);
    // Behind the player: out of view every frame (`perceive` reads it from where the player looks).
    away.position.set(0, 0, 6);
    away.char.root.position.copy(away.position);
    away.inView = false;
    air.airborne = true;
    air.verticalSpeed = 3;
    ice.frozen = 5;
    frames(1);
    expect([seen.physical, away.physical, air.physical, ice.physical]).toEqual([true, false, false, false]);
    // The player turns away: the one held is kept a while, then given back.
    (ctx.player as { forward: THREE.Vector3 }).forward.set(0, 0, 1);
    frames(30);
    expect(seen.physical).toBe(true);
    frames(60);
    expect(seen.physical).toBe(false);
    expect(manager.alwaysOn.released).toBeGreaterThan(0);
  });

  it('with `?alwayson=0` none is taken', () => {
    AlwaysOnTuning.count = 4;
    DevFlags.alwaysOn = false;
    try {
      const { spawn, calls, frames } = world();
      const e = spawn('gunner', 5);
      frames(5);
      expect(e.physical).toBe(false);
      expect(calls).toHaveLength(0);
    } finally {
      DevFlags.alwaysOn = true;
    }
  });
});
