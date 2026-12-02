/**
 * Fire and the enemies (the gore update, F1 and F3): char rises with fire damage taken, a death by fire is charred however
 * fast it was, and the corpse is handed to gore still burning. The real EnemyManager and DamageModel, with gore counted
 * instead of drawn.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import type { GoreRegion } from '../characters/rig';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import type { EnemyId } from '../core/gameplay';
import { makeCtx } from '../sandbox/harness';
import { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';
import type { AiWorld } from './aiWorld';
import { fearsFire, panic } from './behaviours';
import { BURN_WATCHED, burnFear, FEAR, killDread, moraleState } from './outpost/morale';
import type { Outpost } from './outpost';
import { Soldier } from './outpost/soldier';
import { WoundSystem } from './wounds';

type Burnt = CharacterInstance & { burn: number };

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

/** A world with one real enemy manager in it, and a gore that writes down the order it was called in. */
function world() {
  const player = { position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const calls: string[] = [];
  const note = (name: string) => vi.fn(() => { calls.push(name); });
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1),
    sever: vi.fn((char: CharacterInstance, region: GoreRegion) => { (char.severed as Set<GoreRegion>).add(region); return { regions: [region], stump: new THREE.Vector3() }; }),
    knockdown: vi.fn(() => true), downed: vi.fn(() => null), handedBack: vi.fn(() => null), rouse: vi.fn(),
    ragdoll: note('ragdoll'), collapse: note('collapse'), headshot: note('headshot'), gib: note('gib'), slice: note('slice'), blowOut: vi.fn(),
    vaporize: note('vaporize'), owns: () => false, alight: note('alight'), burnOn: note('burnOn'),
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const spawn = (id: EnemyId, z = -6) => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, z))!;
    e.dist = Math.abs(z);
    e.inView = true;
    return e;
  };
  return { ctx, manager, gore, calls, spawn };
}

/** One bite of the Kiln's stream: 9, as weapons/Flames deals it. */
const bite = (amount = 9): DamageInfo => ({ amount, type: 'fire', point: new THREE.Vector3(0, 1.2, -5.8), dir: new THREE.Vector3(0, 0, -1), force: 1, source: 'kiln', region: 'chest', bone: B.chest });
const round = (amount: number): DamageInfo => ({ amount, type: 'bullet', point: new THREE.Vector3(0, 1.2, -5.8), dir: new THREE.Vector3(0, 0, -1), force: 5, source: 'smg', region: 'chest', bone: B.chest });

afterEach(() => { DevFlags.fire = DevFlags.fireRules = true; });

describe('fire rules', () => {
  it('reaches the Brute under his plates and the Riot behind his shield', () => {
    const { manager, spawn } = world();
    const brute = spawn('brute');
    const riot = spawn('riot');
    const armour = brute.armor;
    expect(armour).toBeGreaterThan(0);
    for (const e of [brute, riot]) {
      e.yaw = 0;
      e.ward = 10;
      expect(manager.applyDamage(e, bite()).dealt).toBe(9);
      expect(e.health).toBe(e.maxHealth - 9);
    }
    expect(brute.armor).toBe(armour);
    expect(riot.shield).toBeDefined();
    DevFlags.fireRules = false;
    manager.applyDamage(brute, bite());
    expect(brute.health).toBe(brute.maxHealth - 9);
    expect(brute.armor).toBeLessThan(armour);
  });

  it.each([undefined, 'sticky', 'direct'] as const)('rolls out ordinary fire only (coating %s)', mode => {
    const { ctx, manager, spawn } = world();
    const e = spawn('trooper');
    const ai = { ctx, now: 2 } as AiWorld;
    const wounds = new WoundSystem(ai, {} as Outpost, manager);
    const soldier = new Soldier();
    soldier.e = e;
    soldier.injuries.rollAt = 1.5;
    manager.afflict(e, 'burn', 4, mode);
    const drop = vi.spyOn(manager.model, 'drop').mockImplementation(() => {});
    const tick = wounds as unknown as { tickStanding(s: Soldier, b: Soldier['injuries'], now: number): void };
    tick.tickStanding(soldier, soldier.injuries, ai.now);
    expect(e.burning).toBe(mode ? 4 : 0.7);
    expect(drop).toHaveBeenCalledTimes(mode ? 0 : 1);
  });

  it.each([
    ['trooper', undefined, 4],
    ['brute', undefined, 7.1],
    ['trooper', 'direct', 2.5],
    ['brute', 'direct', 2.5],
  ] as const)('burns through a %s with coating %s and kills by fire at about %ss', (id, mode, total) => {
    const { ctx, manager, spawn } = world();
    const e = spawn(id);
    let death = '';
    ctx.events.on('enemy:killed', event => { death = event.damage?.type ?? ''; });
    manager.afflict(e, 'burn', 8, mode);
    const now = burnFor(manager, e, 8);
    expect(now).toBeCloseTo(total, 1);
    expect(now - e.burnCollapseAt + 1.5).toBeCloseTo(1.5, 1);
    expect(death).toBe('fire');
  });

  it.each(['burner', 'juggernaut', 'titan'] as const)('exempts the %s from cooking through', id => {
    const { manager, spawn } = world();
    const e = spawn(id);
    e.entrance = 'none';
    manager.afflict(e, 'burn', 4, 'direct');
    burnFor(manager, e, 4);
    expect(e.burnCooked).toBe(0);
    expect(e.burnCollapseAt).toBe(0);
    expect(e.alive).toBe(true);
  });
});

/** Advance the real status tick with the rest of the test range held still. */
function burnFor(manager: EnemyManager, e: Enemy, seconds: number): number {
  const loop = manager as unknown as { w: AiWorld; hasHazards: boolean; updateStatus(e: Enemy, dt: number): void };
  loop.hasHazards = false;
  let frame = 0;
  for (; frame < seconds * 60 && e.alive; frame++) {
    loop.w.now = (frame + 1) / 60;
    loop.updateStatus(e, 1 / 60);
  }
  return frame / 60;
}

describe('fire chars by the damage it does', () => {
  it('each bite blackens the skin by its share of the body, with no time passing', () => {
    const { manager, spawn } = world();
    const e = spawn('husk');
    const char = e.char as Burnt;
    manager.applyDamage(e, bite());
    const one = char.burn;
    expect(one).toBeCloseTo((9 / e.maxHealth) * 0.7, 5);
    manager.applyDamage(e, bite());
    expect(char.burn).toBeCloseTo(one * 2, 5);
    expect(e.charred).toBe(char.burn);
  });

  it('a man the flamethrower kills in a quarter of a second is charred, and his corpse is handed over still burning', () => {
    const { manager, gore, calls, spawn } = world();
    const e = spawn('husk');
    const char = e.char as Burnt;
    let bites = 0;
    while (e.alive && bites < 40) {
      manager.applyDamage(e, bite());
      bites++;
    }
    expect(e.alive).toBe(false);
    // 30 bites a second: dead well inside half a second.
    expect(bites).toBeLessThan(15);
    expect(char.burn).toBeGreaterThanOrEqual(0.85);
    expect(char.burn).toBeLessThan(1);
    expect(gore.burnOn).toHaveBeenCalledTimes(1);
    // Before the death is picked, so what that death throws off burns too.
    expect(calls[0]).toBe('burnOn');
    expect(calls.length).toBeGreaterThan(1);
  });

  it('a burning man killed by a bullet burns on, with the char he had', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('husk');
    manager.afflict(e, 'burn', 4);
    manager.applyDamage(e, round(9999));
    expect(e.alive).toBe(false);
    expect(gore.burnOn).toHaveBeenCalledTimes(1);
    expect((e.char as Burnt).burn).toBeLessThan(0.85);
  });

  it('a man who was never on fire does not', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('husk');
    manager.applyDamage(e, round(9999));
    expect(e.alive).toBe(false);
    expect(gore.burnOn).not.toHaveBeenCalled();
    expect((e.char as Burnt).burn).toBe(0);
  });

  it('what is built to burn does not char, but its corpse still burns', () => {
    const { manager, gore, spawn } = world();
    const e = spawn('burner');
    manager.afflict(e, 'burn', 4);
    manager.applyDamage(e, bite());
    expect((e.char as Burnt).burn).toBe(0);
    manager.applyDamage(e, round(99999));
    expect(gore.burnOn).toHaveBeenCalledWith(e.char, true);
  });

  it('a guest shown a fire hit chars its copy the same, and takes no health', () => {
    const { manager, spawn } = world();
    const e = spawn('husk');
    manager.predictDamage(e, bite());
    expect((e.char as Burnt).burn).toBeCloseTo((9 / e.maxHealth) * 0.7, 5);
    expect(e.health).toBe(e.maxHealth);
  });

  it('with the switch off fire is as it was: no char from damage, nothing handed on', () => {
    DevFlags.fire = false;
    const { manager, gore, spawn } = world();
    const e = spawn('husk');
    manager.applyDamage(e, bite());
    expect((e.char as Burnt).burn).toBe(0);
    while (e.alive) manager.applyDamage(e, bite());
    expect(gore.burnOn).not.toHaveBeenCalled();
  });
});

describe('where the fire caught (F2)', () => {
  it('a flame that strikes a body says where: the bone and the point of the hit', () => {
    const { manager, spawn } = world();
    const e = spawn('trooper');
    const d = bite();
    manager.applyDamage(e, d);
    expect(e.char.setBurnOrigin).toHaveBeenCalledWith(B.chest, d.point);
  });

  it('the burn that follows, and a bullet, do not', () => {
    const { manager, spawn } = world();
    const e = spawn('trooper');
    manager.applyDamage(e, round(5));
    manager.applyDamage(e, { ...bite(3), source: 'burn', bone: undefined });
    expect(e.char.setBurnOrigin).not.toHaveBeenCalled();
  });
});

describe('fire and nerve (F3)', () => {
  it('a burning man forgets the fight; the dead and what is built to burn do not', () => {
    const { manager, spawn } = world();
    const score = (id: EnemyId) => {
      const e = spawn(id);
      manager.afflict(e, 'burn', 4);
      return { fears: fearsFire(e), panic: panic().score(e, undefined as never) };
    };
    for (const id of ['trooper', 'gunner', 'brute', 'rocketeer', 'sniper', 'riot', 'warden'] as EnemyId[]) {
      expect(score(id), id).toEqual({ fears: true, panic: 4 });
    }
    // The owner, 2026-11-18: "zombies are not unnerved by fire and keep attacking".
    for (const id of ['husk', 'stalker', 'leaper', 'bomber', 'juggernaut', 'burner'] as EnemyId[]) {
      expect(score(id), id).toEqual({ fears: false, panic: 0 });
    }
  });

  it('a man who is not on fire does not panic', () => {
    const { spawn } = world();
    expect(panic().score(spawn('trooper'), undefined as never)).toBe(0);
  });

  it('watching a comrade burn costs nerve faster than any other steady loss', () => {
    expect(FEAR.burning).toBeGreaterThan(FEAR.underFire);
    expect(FEAR.burning).toBeGreaterThan(FEAR.monsterClose);
    expect(burnFear(0, 0)).toBe(0);
    expect(burnFear(1, 0)).toBe(FEAR.burning);
    // No more than two of each count: past that he is not watching any one of them.
    expect(burnFear(5, 5)).toBe(BURN_WATCHED * (FEAR.burning + FEAR.pyre));
    // One man alight for four seconds takes a steady man (100) to shaken, two take him to panic.
    expect(moraleState(100 - burnFear(1, 0) * 4.5, 0)).toBe('shaken');
    expect(moraleState(100 - burnFear(2, 0) * 4, 0)).toBe('panicked');
  });

  it('a man burnt to death is an uglier death, for Dread and for those near him', () => {
    const plain = { gibbed: false, sliced: false, headshot: false, severed: 0 };
    expect(killDread({ ...plain, burned: true })).toBeGreaterThan(killDread(plain));
    expect(FEAR.burnedAlive).toBeGreaterThan(0);
  });
});
