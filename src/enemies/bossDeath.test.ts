/**
 * A boss's death (the owner, 2026-12-02: "Burning a juggernaut and killing him glitches out he cant do his normal explode death
 * when burned so it just locks into an eternal slowmo"). The real EnemyManager, DamageModel, Juggernaut and Titan
 * controllers and the real game clock; gore and the blast counted instead of drawn. Every death that starts the boss's
 * slow-mo must end it and blow the body apart, whatever was burning, whatever killed it, and whatever threw on the way.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import type { EnemyId } from '../core/gameplay';
import { GameTime, SCALE_CAPS } from '../core/time';
import { makeCtx } from '../sandbox/harness';
import { noop } from '../core/stubs';
import { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn() };
  const char = { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), setFrost: vi.fn(),
    burn: 0, setBurn(amount: number) { char.burn = amount; }, setEmber: vi.fn(), setBurnOrigin: vi.fn() };
  return char as unknown as CharacterInstance;
}

function world() {
  const player = { position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const gibbed: CharacterInstance[] = [];
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1),
    sever: vi.fn((char: CharacterInstance, region: string) => { (char.severed as Set<string>).add(region); return { regions: [region], stump: new THREE.Vector3() }; }),
    knockdown: vi.fn(() => true), downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(),
    ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(),
    gib: vi.fn((char: CharacterInstance) => { gibbed.push(char); }), owns: () => false, alight: vi.fn(), burnOn: vi.fn(),
  };
  const blasts: string[] = [];
  const combat = { explode: vi.fn((_at: THREE.Vector3, o: { source: string }) => { blasts.push(o.source); }) };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { combat: unknown }).combat = combat;
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  // Their attacks' warnings on the floor are drawn things, built by `init` with the page: a stand-in here.
  (manager as unknown as { telegraphs: unknown }).telegraphs = noop('telegraphs');
  // Far off down the range: nothing of theirs reaches the player.
  const spawn = (id: EnemyId, z = -300) => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, z))!;
    e.entrance = 'none';
    e.mode = 'hold';
    e.dist = Math.abs(z);
    e.inView = true;
    return e;
  };
  /** Frames of the whole enemy system at 60 fps on the real clock: the burn's ticks, the death, its last act. */
  const frames = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * 60; i++) {
      ctx.time.tick(1 / 60);
      manager.update();
      each?.();
    }
  };
  return { ctx, manager, gore, gibbed, blasts, spawn, frames };
}

const round = (amount: number): DamageInfo => ({ amount, type: 'bullet', point: new THREE.Vector3(0, 2, -299.4), dir: new THREE.Vector3(0, 0, -1), force: 5, source: 'smg', region: 'chest', bone: B.chest });

afterEach(() => { DevFlags.fire = DevFlags.fireRules = true; });

describe('a burning Juggernaut dies his own death', () => {
  it.each(['fire ticks', 'a gun'] as const)('killed by %s, explodes and gives the world its speed back', how => {
    const { ctx, manager, gibbed, blasts, spawn, frames } = world();
    const e = spawn('juggernaut');
    manager.afflict(e, 'burn', 30, 'direct');
    // Burnt a while first: his skin is well on its way when he goes.
    frames(2);
    expect(e.alive).toBe(true);
    expect(e.burning).toBeGreaterThan(0);
    let slowest = 1;
    if (how === 'fire ticks') {
      e.health = 60;
      frames(3, () => { slowest = Math.min(slowest, ctx.time.slowmo); });
    } else {
      for (let i = 0; i < 60 && e.alive; i++) manager.applyDamage(e, round(400));
      frames(3, () => { slowest = Math.min(slowest, ctx.time.slowmo); });
    }
    expect(e.alive).toBe(false);
    // His death slowed the world (it is still the death the owner liked)...
    expect(slowest).toBeLessThan(0.5);
    // ...ended in the blast and the gibs...
    frames(4);
    expect(blasts).toContain('juggernaut');
    expect(gibbed).toContain(e.char);
    expect(manager.bossDying).toBe(false);
    // ...and the world is back at full speed.
    expect(ctx.time.slowmo).toBe(1);
    expect(ctx.time.scale).toBe(1);
  });

  it('dies his own death even when something listening to the kill throws', () => {
    const { ctx, manager, gibbed, blasts, spawn, frames } = world();
    const e = spawn('juggernaut');
    manager.afflict(e, 'burn', 30, 'direct');
    frames(1);
    ctx.events.on('enemy:killed', () => { throw new Error('a listener broke'); });
    e.health = 60;
    // The frame guard catches what the kill threw, as the game's does; the death goes on regardless.
    for (let i = 0; i < 7 * 60; i++) {
      ctx.time.tick(1 / 60);
      try { manager.update(); } catch { /* Game.guard */ }
    }
    expect(e.alive).toBe(false);
    expect(blasts).toContain('juggernaut');
    expect(gibbed).toContain(e.char);
    expect(ctx.time.slowmo).toBe(1);
  });

  it('dies his own death when his death throes throw every frame', () => {
    const { ctx, manager, gibbed, spawn, frames } = world();
    const e = spawn('juggernaut');
    manager.afflict(e, 'burn', 30, 'direct');
    frames(1);
    e.boss!.dying = () => { throw new Error('a throe broke'); };
    manager.applyDamage(e, round(1e5));
    while (e.alive) manager.applyDamage(e, round(1e5));
    frames(2);
    expect(gibbed).toContain(e.char);
    frames(2);
    expect(ctx.time.slowmo).toBe(1);
  });

  it('a burning Titan takes its burning field with it and its slow-mo ends', () => {
    const { ctx, manager, gibbed, blasts, spawn, frames } = world();
    const titan = spawn('titan', -320);
    const men = [spawn('trooper', -306), spawn('juggernaut', -312), spawn('husk', -304)];
    for (const o of [titan, ...men]) manager.afflict(o, 'burn', 30, 'direct');
    frames(1);
    while (titan.alive) manager.applyDamage(titan, round(1e5));
    for (const o of men) expect(o.alive).toBe(false);
    frames(10);
    expect(blasts).toContain('titan');
    expect(blasts).toContain('juggernaut');
    expect(gibbed).toContain(titan.char);
    expect(manager.bossDying).toBe(false);
    expect(ctx.time.slowmo).toBe(1);
  });
});

describe('death slow-mo has a hard cap', () => {
  it.each(Object.entries(SCALE_CAPS))('%s lets go by itself after %s s of real time if nothing ends it', (id, cap) => {
    const time = new GameTime();
    time.pushScale(id, 0.4, 0.05, 0.5);
    let t = 0;
    for (; t < cap - 0.1; t += 1 / 60) time.tick(1 / 60);
    expect(time.slowmo).toBeLessThan(0.5);
    for (let i = 0; i < 2 * 60; i++) time.tick(1 / 60);
    expect(time.slowmo).toBe(1);
    expect(time.scale).toBe(1);
  });

  it('counts from the latest boss death, and leaves the players own slow-mo alone', () => {
    const time = new GameTime();
    time.pushScale('bossDeath', 0.4, 0.05, 0.5);
    for (let i = 0; i < 6 * 60; i++) time.tick(1 / 60);
    // A second boss goes: its death gets the whole cap again.
    time.pushScale('bossDeath', 0.4, 0.05, 0.5);
    for (let i = 0; i < 6 * 60; i++) time.tick(1 / 60);
    expect(time.slowmo).toBeLessThan(0.5);
    // Focus and the SLOWMO perk end by their own rules (their own meters), never by this cap.
    time.popScale('bossDeath');
    time.pushScale('slowmo', 0.25, 0.18, 0.4);
    for (let i = 0; i < 30 * 60; i++) time.tick(1 / 60);
    expect(time.slowmo).toBeCloseTo(0.25, 5);
  });
});
