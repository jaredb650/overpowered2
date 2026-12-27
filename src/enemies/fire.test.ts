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
import { FireSim } from '../world/fire';
import { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';
import type { AiWorld } from './aiWorld';
import { fearsFire, panic } from './behaviours';
import { BURN_WATCHED, burnFear, FEAR, killDread, moraleState } from './outpost/morale';
import type { Outpost } from './outpost';
import { Soldier } from './outpost/soldier';
import { WoundSystem } from './wounds';
import { enlist } from './outpost/soldier';
import { FIRE_CONTACT, ROLL_SMOTHER, SLOW_BURN_SECONDS, SURVIVOR_HEALTH, SURVIVOR_LIVES } from './slowBurn';
import { scorched } from './behaviours';
import { burnMuted, burnVoiceState } from './burnt';
import { brand } from '../weapons/kilnMods';
import { KILN_MODS } from '../weapons/kilnMods';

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

afterEach(() => { DevFlags.fire = DevFlags.fireRules = DevFlags.slowBurn = true; vi.restoreAllMocks(); });

describe('fire rules', () => {
  it('reaches the Brute under his plates and the Riot behind his shield', () => {
    const { manager, spawn } = world();
    const brute = spawn('brute');
    const riot = spawn('riot');
    const armour = brute.armor;
    expect(armour).toBeGreaterThan(0);
    // A man burns slowly (slowBurn.ts): the flame itself lands at FIRE_CONTACT on him, plates or not.
    for (const e of [brute, riot]) {
      e.yaw = 0;
      e.ward = 10;
      expect(manager.applyDamage(e, bite()).dealt).toBeCloseTo(9 * FIRE_CONTACT, 5);
      expect(e.health).toBeCloseTo(e.maxHealth - 9 * FIRE_CONTACT, 5);
    }
    expect(brute.armor).toBe(armour);
    expect(riot.shield).toBeDefined();
    DevFlags.slowBurn = false;
    const bare = spawn('brute');
    expect(manager.applyDamage(bare, bite()).dealt).toBe(9);
    DevFlags.fireRules = false;
    const old = spawn('brute');
    manager.applyDamage(old, bite());
    // The old rules: his plates take it.
    expect(old.health).toBe(old.maxHealth);
    expect(old.armor).toBeLessThan(armour);
  });

  it.each([undefined, 'sticky', 'direct'] as const)('without the slow burn, rolls out ordinary fire only (coating %s)', mode => {
    DevFlags.slowBurn = false;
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
  ] as const)('without the slow burn, burns through a %s with coating %s and kills by fire at about %ss', (id, mode, total) => {
    DevFlags.slowBurn = false;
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

/** Runs the real status tick from world time `from` to `to` (or his death); returns the world time it stopped at. */
function burnUntil(manager: EnemyManager, e: Enemy, from: number, to: number): number {
  const loop = manager as unknown as { w: AiWorld; hasHazards: boolean; updateStatus(e: Enemy, dt: number): void };
  loop.hasHazards = false;
  let frame = Math.round(from * 60);
  const last = Math.round(to * 60);
  for (; frame < last && e.alive; frame++) {
    loop.w.now = (frame + 1) / 60;
    loop.updateStatus(e, 1 / 60);
  }
  return frame / 60;
}

describe('the slow burn (slowBurn.ts)', () => {
  /** Nobody rolls: every die comes up high. */
  const noRoll = () => vi.spyOn(Math, 'random').mockReturnValue(0.99);

  it.each([
    ['trooper', undefined, SLOW_BURN_SECONDS + 1.5],
    ['trooper', 'direct', SLOW_BURN_SECONDS + 1.5],
    ['gunner', 'sticky', SLOW_BURN_SECONDS * 1.24 + 1.5],
    ['brute', undefined, SLOW_BURN_SECONDS * 1.5 + 1.5],
  ] as const)('a %s set alight (coating %s) burns on and dies of it at about %ss', (id, mode, total) => {
    noRoll();
    const { ctx, manager, spawn } = world();
    const e = spawn(id);
    let death = '';
    ctx.events.on('enemy:killed', event => { death = event.damage?.type ?? ''; });
    // A touch of fire, or the stream's coat: either way it takes hold and burns on by itself.
    manager.afflict(e, 'burn', mode ? 8 : 2.5, mode);
    expect(burnUntil(manager, e, 0, 20)).toBe(20);
    expect(e.alive).toBe(true);
    expect(e.burning).toBeGreaterThan(0);
    // The fire on him takes a little at a time: the clock, not his health, is what kills him.
    expect(e.health / e.maxHealth).toBeGreaterThan(0.5);
    const now = burnUntil(manager, e, 20, 90);
    expect(e.alive).toBe(false);
    expect(now).toBeGreaterThanOrEqual(30);
    expect(now).toBeCloseTo(total, 0);
    expect(death).toBe('fire');
  });

  it('the stream itself barely hurts a man: a second of it on him leaves most of his health, and he is alight', () => {
    noRoll();
    const { manager, spawn } = world();
    const e = spawn('trooper');
    for (let i = 0; i < 30; i++) {
      manager.applyDamage(e, bite());
      manager.afflict(e, 'burn', 8, 'direct');
    }
    expect(e.alive).toBe(true);
    expect(e.health / e.maxHealth).toBeGreaterThan(0.7);
    expect(e.burning).toBeGreaterThan(0);
    // Held on him it still kills, in about four seconds.
    let bites = 30;
    while (e.alive && bites < 300) { manager.applyDamage(e, bite()); bites++; }
    expect(bites / 30).toBeGreaterThan(3);
    expect(bites / 30).toBeLessThan(5);
  });

  it('only flames are cut down: the orbital laser, a beam or acid lands in full on a man', () => {
    const { manager, spawn } = world();
    for (const source of ['orbital', 'ally_tiamat_eyebeam', 'spitter_acid', 'rocket_wp']) {
      const e = spawn('trooper');
      expect(manager.applyDamage(e, { ...bite(), source }).dealt).toBe(9);
    }
    for (const source of ['kiln', 'frame_flamer', 'world_fire', 'shack_fire', 'structure_fire']) {
      const e = spawn('trooper');
      expect(manager.applyDamage(e, { ...bite(), source }).dealt).toBeCloseTo(9 * FIRE_CONTACT, 5);
    }
  });

  it('thermite stays fast: a branded man is dead in about 2 s, and never rolls', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.01);
    const { manager, spawn } = world();
    const e = spawn('trooper');
    const drop = vi.spyOn(manager.model, 'drop').mockImplementation(() => {});
    manager.afflict(e, 'burn', 8, 'direct');
    brand(e, KILN_MODS.thermite.burnRate);
    const now = burnUntil(manager, e, 0, 10);
    expect(e.alive).toBe(false);
    expect(now).toBeGreaterThan(1.2);
    expect(now).toBeLessThan(2.5);
    expect(drop).not.toHaveBeenCalled();
  });

  it('white phosphorus stays fast: dead by 3.5 s', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.01);
    const { manager, spawn } = world();
    const e = spawn('trooper');
    manager.afflict(e, 'burn', 8, 'sticky');
    e.burnKind = 'wp';
    const now = burnUntil(manager, e, 0, 10);
    expect(e.alive).toBe(false);
    expect(now).toBeLessThan(3.6);
  });

  it('the dead are not men: a burning Husk goes as fast as before', () => {
    const { manager, spawn } = world();
    const e = spawn('husk');
    manager.afflict(e, 'burn', 8, 'direct');
    expect(burnUntil(manager, e, 0, 10)).toBeLessThan(4);
  });

  it('stop, drop and roll: he throws himself down, the fire is out, and he lives on burnt and out of the fight', () => {
    // Every die low: he will roll, as soon as he may (3 s in), and his burns take him as soon as they may (60 s on).
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { manager, spawn } = world();
    const e = spawn('trooper');
    const drop = vi.spyOn(manager.model, 'drop').mockImplementation(() => {});
    manager.afflict(e, 'burn', 2.5);
    burnUntil(manager, e, 0, 2.9);
    expect(drop).not.toHaveBeenCalled();
    expect(e.burnSurvivor).toBe(false);
    burnUntil(manager, e, 2.9, 3.1);
    expect(drop).toHaveBeenCalledTimes(1);
    // A roll on the floor (the knockdown's `roll` seconds), from the chest.
    expect(drop.mock.calls[0]![2]).toBe(B.chest);
    expect(drop.mock.calls[0]![3]).toBeGreaterThan(2);
    expect(e.burnSurvivor).toBe(true);
    expect(e.burnt).toBe(true);
    expect(e.health).toBeLessThanOrEqual(e.maxHealth * SURVIVOR_HEALTH + 1e-6);
    const health = e.health;
    burnUntil(manager, e, 3.1, 3.1 + ROLL_SMOTHER + 0.1);
    expect(e.burning).toBeLessThanOrEqual(0);
    // No leftover burn: half a minute later he is alive, out, and as hurt as he was.
    burnUntil(manager, e, 4.6, 34.6);
    expect(e.alive).toBe(true);
    expect(e.burning).toBeLessThanOrEqual(0);
    expect(e.health).toBeGreaterThan(health - 1);
    expect(e.burnCollapseAt).toBe(0);
    // Burnt for good: no lines of his own; out of the fight, he sobs. He shambles and does not panic.
    expect(burnMuted(e)).toBe(true);
    expect(burnVoiceState(e, true)).toBe('sob');
    const w = (manager as unknown as { w: AiWorld }).w;
    expect(scorched().score(e, w)).toBeGreaterThan(5);
    expect(panic().score(e, w)).toBe(0);
    // His burns take him, so a wave still ends.
    const end = burnUntil(manager, e, 34.6, 3.1 + SURVIVOR_LIVES[1] + 1);
    expect(e.alive).toBe(false);
    expect(end).toBeCloseTo(3.1 + SURVIVOR_LIVES[0], 0);
  });

  it('a burning soldier needs sustained contact and the fire can only pass to one squadmate', () => {
    noRoll();
    const { manager, spawn } = world();
    const torch = spawn('trooper', -6);
    const survivor = spawn('trooper', -6.4);
    const coated = spawn('trooper', -6.5);
    const nearest = spawn('trooper', -6.9);
    const other = spawn('trooper', -5.05);
    const next = spawn('trooper', -7.8);
    survivor.burnSurvivor = true;
    coated.burnRules = { cook: 1, bite: 1, contact: 1, spread: false };
    manager.afflict(torch, 'burn', 1.6);
    burnUntil(manager, torch, 0, 0.95);
    expect(nearest.burning).toBe(0);
    burnUntil(manager, torch, 0.95, 1.4);
    expect(nearest.burning).toBeGreaterThan(0);
    burnUntil(manager, torch, 1.4, 5);
    burnUntil(manager, nearest, 1.4, 5);
    for (const e of [survivor, coated, other, next]) expect(e.burning).toBe(0);
  });

  it('a close pass does not bank heat for another encounter or light soldiers at squad spacing', () => {
    noRoll();
    const { manager, spawn } = world();
    const torch = spawn('trooper', -6);
    const nearby = spawn('trooper', -6.9);
    const distant = spawn('trooper', -7.5);
    manager.afflict(torch, 'burn', 1.6);
    burnUntil(manager, torch, 0, 0.8);
    nearby.position.z = nearby.center.z = -8;
    burnUntil(manager, torch, 0.8, 3);
    nearby.position.z = nearby.center.z = -6.9;
    burnUntil(manager, torch, 3, 3.8);
    expect(nearby.burning).toBe(0);
    expect(distant.burning).toBe(0);
  });

  it('ordinary burning clothes do not ignite dry grass and bypass the contact rule', () => {
    noRoll();
    const { ctx, manager, spawn } = world();
    const fire = new FireSim(ctx, { dirX: 0, dirZ: 0, speed: 0, gust: 0, dryness: 1.5, wetness: 0 });
    Object.assign(ctx, { enemies: manager, world: { objects: { fire } } });
    const torch = spawn('trooper', 0);
    const neighbour = spawn('trooper', 1.2);
    manager.afflict(torch, 'burn', 1.6);
    for (let i = 0; i < 60; i++) {
      burnUntil(manager, torch, i / 10, (i + 1) / 10);
      fire.update(0.1);
      expect(fire.heatAt(torch.position)).toBe(0);
    }
    expect(neighbour.burning).toBe(0);
    // The same ground still catches from a direct heat source.
    fire.addHeat(torch.position, 1.4, 1);
    expect(fire.heatAt(torch.position)).toBeGreaterThan(0);
  });

  it('sticky fuel cannot be rolled out: a coated man rolls only once the coat has burnt off', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { manager, spawn } = world();
    const e = spawn('trooper');
    const drop = vi.spyOn(manager.model, 'drop').mockImplementation(() => {});
    manager.afflict(e, 'burn', 8, 'direct');
    burnUntil(manager, e, 0, 7.9);
    expect(drop).not.toHaveBeenCalled();
    burnUntil(manager, e, 7.9, 8.2);
    expect(drop).toHaveBeenCalledTimes(1);
    expect(e.burnSurvivor).toBe(true);
  });

  it('about a third of a burning squad rolls it out', () => {
    let survivors = 0;
    const n = 200;
    const { manager, spawn } = world();
    vi.spyOn(manager.model, 'drop').mockImplementation(() => {});
    for (let i = 0; i < n; i++) {
      const e = spawn('trooper');
      manager.afflict(e, 'burn', 2.5);
      burnUntil(manager, e, 0, 12);
      if (e.burnSurvivor) survivors++;
      manager.applyDamage(e, round(9999));
    }
    expect(survivors / n).toBeGreaterThan(0.25);
    expect(survivors / n).toBeLessThan(0.45);
  });

  it('an Outpost soldier who rolled it out crawls or shambles, unarmed, with no last stand', () => {
    const { ctx, manager, spawn } = world();
    for (const [die, crawls] of [[0.01, true], [0.99, false]] as const) {
      const e = spawn('trooper');
      const o = { setDowned: vi.fn(), dropWeapon: vi.fn((s: Soldier) => { s.weapon = 'none'; }), soldiers: [] };
      const ai = { ctx, now: 5 } as AiWorld;
      const wounds = new WoundSystem(ai, o as unknown as Outpost, manager);
      const s = new Soldier();
      s.e = e;
      s.weapon = 'primary';
      enlist(e, s);
      vi.spyOn(wounds, 'bodyOf').mockReturnValue(s.injuries);
      vi.spyOn(Math, 'random').mockReturnValue(die);
      wounds.burnSurvived(e, 70);
      vi.restoreAllMocks();
      const b = s.injuries;
      expect(b.floored).toBe(crawls);
      expect(o.dropWeapon).toHaveBeenCalledTimes(1);
      expect(b.lastStand).toBe('none');
      expect(b.lastStandRolled).toBe(true);
      if (crawls) expect(b.bleedsOutAt).toBeGreaterThanOrEqual(70);
      else {
        expect(b.limp).not.toBe(0);
        expect(b.speed).toBeLessThanOrEqual(0.6);
      }
    }
  });

  it('with the switch off a man burns through as before', () => {
    DevFlags.slowBurn = false;
    const { manager, spawn } = world();
    const e = spawn('trooper');
    manager.afflict(e, 'burn', 8);
    expect(burnUntil(manager, e, 0, 10)).toBeLessThan(5);
  });
});

describe('water on a burning man (EnemyManager `douse`)', () => {
  const wetWorld = () => {
    const g = world();
    vi.spyOn(Math, 'random').mockReturnValue(0.99); // Nobody rolls.
    const hiss = vi.fn(), wet = { at: vi.fn((): { kind: string } | null => null), hiss };
    (g.ctx as { world: unknown }).world = { ...g.ctx.world, objects: { wet } };
    return { ...g, wet };
  };

  it('caught in time, he is put out and goes back to the fight', () => {
    const { manager, spawn, wet } = wetWorld(), e = spawn('trooper');
    manager.afflict(e, 'burn', 2.5);
    burnUntil(manager, e, 0, 5);
    expect(e.burning).toBeGreaterThan(0);
    wet.at.mockReturnValue({ kind: 'rain' });
    burnUntil(manager, e, 5, 6);
    expect(e.burning).toBe(0);
    expect(wet.hiss).toHaveBeenCalled();
    expect([e.alive, e.burnSurvivor, e.burnt]).toEqual([true, false, false]);
    expect(panic().score(e, {} as AiWorld)).toBe(0);
  });

  it('put out late, he lives and is done', () => {
    const { manager, spawn, wet } = wetWorld(), e = spawn('trooper');
    manager.afflict(e, 'burn', 2.5);
    burnUntil(manager, e, 0, 18);
    wet.at.mockReturnValue({ kind: 'foam' });
    burnUntil(manager, e, 18, 19);
    expect([e.burning, e.alive, e.burnSurvivor]).toEqual([0, true, true]);
    expect(e.health).toBeLessThanOrEqual(e.maxHealth * SURVIVOR_HEALTH);
  });

  it.each(['wp', 'thermite'])('%s burns on under water', what => {
    const { manager, spawn, wet } = wetWorld(), e = spawn('trooper');
    wet.at.mockReturnValue({ kind: 'pool' });
    manager.afflict(e, 'burn', 6);
    if (what === 'wp') e.burnKind = 'wp'; else brand(e, KILN_MODS.thermite.burnRate);
    burnUntil(manager, e, 0, 1.2);
    expect(e.burning).toBeGreaterThan(0);
    expect(wet.hiss).not.toHaveBeenCalled();
  });
});
