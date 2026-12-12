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
import { RIP, SNAP, SPIKE } from './juggernaut/direction';
import { NeckChain } from '../gore/stumps/neckChain';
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

describe('crawler executions', () => {
  function setup(front: boolean) {
    const g = world();
    const { ctx, manager } = g;
    const e = g.spawn('juggernaut', 0);
    const p = ctx.player;
    Object.assign(p, {
      state: 'ground', parked: false, health: 70, maxHealth: 100, armor: 0, pitch: -0.4, yaw: front ? 0 : Math.PI / 2,
      park() { this.parked = true; }, unpark() { this.parked = false; },
      carry(at: THREE.Vector3) { p.position.copy(at); p.eye.copy(at); p.eye.y += 1.63; },
      addArmor: vi.fn(), heal: vi.fn(),
    });
    p.carry(new THREE.Vector3(front ? 0 : 2, 0, front ? 2 : 0));
    p.forward.copy(p.eye).negate().normalize();
    Object.assign(ctx, {
      hud: { follow: () => () => {}, feed: vi.fn() },
      weapons: { setHolstered: vi.fn() }, viewmodel: { execHands: { own: vi.fn() } },
      render: { viewCamera: new THREE.PerspectiveCamera(), beforeDraw: new Set(), post: noop('post') },
      physics: { overlapCapsule: () => false, raycastInto: (_o: THREE.Vector3, d: THREE.Vector3) => d.y === -1 },
    });
    e.behaviour = e.behaviours.find(b => b.name === 'crawl')!;
    Object.assign(e.char.anim, { crawling: true });
    e.char.bones.forEach((bone, i) => bone.position.fromArray(e.char.rig.bones[i]!.offset));
    e.char.bones[B.hips]!.position.set(0, 0.3, -0.6);
    e.char.bones[B.hips]!.rotation.x = 1.4;
    e.char.root.updateMatrixWorld(true);
    const cuts = e.char.severed as Set<string>;
    cuts.add('legL');
    cuts.add('shinR');
    manager.model.updateMaim(e);
    e.plates.length = 0;
    manager.juggernautExecutions.init();
    const kills: string[] = [];
    ctx.events.on('execution:kill', ev => kills.push(ev.kind));
    const tick = (count: number) => {
      for (let i = 0; i < count; i++) {
        ctx.time.tick(1 / 60);
        manager.juggernautExecutions.update();
      }
    };
    return { ...g, e, p, cuts, kills, tick, key: ctx.weapons.meleeHold! };
  }

  it('requires both cuts and a settled crawl again at the tap', () => {
    const { e, key, cuts, manager } = setup(true);
    expect(key.offer()).toBe(true);
    for (const cut of ['legL', 'shinR']) {
      cuts.delete(cut);
      cuts.add(cut === 'legL' ? 'footL' : 'footR');
      manager.model.updateMaim(e);
      expect(e.maim.legs).toBe(0);
      expect(key.offer()).toBe(false);
      cuts.add(cut);
    }
    e.airborne = true;
    expect(key.offer()).toBe(false);
    e.airborne = false;
    e.behaviour = null;
    expect(key.offer()).toBe(false);
    e.behaviour = e.behaviours.find(b => b.name === 'crawl')!;
    expect(key.offer()).toBe(true);
    Object.assign(e.char.anim, { crawling: false });
    expect(key.begin()).toBe(false);
  });

  it.each([
    [0, 2, 'backBreaker'],
    [2, 0, 'deadWeight'],
    [-2, 0, 'deadWeight'],
    [0, -2, 'deadWeight'],
  ] as const)('selects the public execution at keypress from (%i, %i) for %s', (x, z, kind) => {
    vi.stubEnv('PROD', true);
    try {
      const { p, key, kills, tick } = setup(kind !== 'backBreaker');
      expect(key.offer()).toBe(true);
      p.carry(new THREE.Vector3(x, 0, z));
      p.forward.copy(p.eye).negate().normalize();
      expect(key.offer()).toBe(true);
      expect(key.begin()).toBe(true);
      tick(255);
      expect(kills).toEqual([kind]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('catches, recoils and opens the collar further before the rip, and can abort at full extension', () => {
    const { e, ctx, key, tick, kills, gore } = setup(false);
    const head = e.char.bones[B.head]!, neck = e.char.bones[B.neck]!;
    const rest = neck.position.clone();
    expect(key.begin()).toBe(true);
    const column = head.children.find(child => child instanceof NeckChain)!;
    expect(column.visible).toBe(false);
    tick(185);
    expect(column.visible).toBe(true);
    const catchAt = neck.position.distanceTo(rest);
    tick(12);
    expect(neck.position.distanceTo(rest)).toBeLessThan(catchAt);
    tick(32);
    expect(neck.position.distanceTo(rest)).toBeGreaterThan(catchAt + 0.1);
    expect(column.children.every(part => part.visible)).toBe(true);
    expect(e.alive).toBe(true);
    expect(gore.sever).not.toHaveBeenCalled();
    ctx.events.emit('execution:abort', { reason: 'cutscene' });
    expect(column.parent).toBeNull();
    expect(neck.position.distanceTo(rest)).toBeLessThan(1e-6);
    expect(kills).toEqual([]);
    expect(key.locked?.()).toBe(false);
  });

  it('prepares the victim depth pass once when the prompt appears, before the first lunge', () => {
    const { e, ctx, key, tick } = setup(false);
    const warm = vi.fn();
    ctx.render.warmViewOccluder = warm;
    tick(3);
    expect(warm).toHaveBeenCalledWith(e.char.root);
    expect(key.begin()).toBe(true);
    expect(warm).toHaveBeenCalledTimes(1);
  });

  it('lands two distinct nonfatal stomps before the climb and keeps the clock running', () => {
    const { e, ctx, key, tick, kills } = setup(true);
    const sound = vi.spyOn(ctx.audio, 'play');
    const hits = () => sound.mock.calls.filter(([id]) => id === 'stomp_hit');
    const head = e.char.bones[B.head]!;
    expect(key.begin()).toBe(true);
    tick(29);
    expect(head.scale.y).toBe(1);
    expect(hits()).toHaveLength(0);
    tick(6);
    const first = head.scale.y;
    expect(first).toBeCloseTo(0.69);
    expect(hits()).toHaveLength(1);
    tick(28);
    expect(head.scale.y).toBe(first);
    tick(6);
    expect(head.scale.y).toBeCloseTo(0.31);
    expect(hits()).toHaveLength(2);
    expect(kills).toEqual([]);
    expect(e.alive).toBe(true);
    expect(ctx.time.scale).toBe(1);
  });

  it('keeps the torn helmet in hand through the slam, then releases it once', () => {
    const { gore, key, ctx, tick, kills } = setup(false);
    const hold = vi.fn((_part: unknown, target: THREE.Vector3 | null, velocity?: THREE.Vector3) => {
      if (!target) expect(velocity!.length()).toBeGreaterThan(4);
      return true;
    });
    const sound = vi.spyOn(ctx.audio, 'play');
    const slams = () => sound.mock.calls.filter(([id]) => id === 'exec_skull_puncture');
    const releases = () => hold.mock.calls.filter(([, at]) => at === null);
    const dent = vi.fn();
    Object.assign(gore, { holdPart: hold, damageCorpse: dent, sever: () => ({ limb: { bone: B.neck } }) });
    expect(key.begin()).toBe(true);
    tick(Math.floor(SPIKE * 60));
    expect(kills).toEqual(['deadWeight']);
    expect(hold).toHaveBeenCalled();
    expect(slams()).toHaveLength(0);
    expect(dent).not.toHaveBeenCalled();
    tick(2);
    expect(slams()).toHaveLength(1);
    expect(releases()).toHaveLength(0);
    tick(65);
    expect(slams()).toHaveLength(1);
    expect(releases()).toHaveLength(1);
    expect(dent).toHaveBeenCalledExactlyOnceWith({ bone: B.head }, expect.objectContaining({ source: 'execute_deadWeight' }));
    expect(kills).toEqual(['deadWeight']);
  });

  it('takes the pull at the collar without stretching the jaw below the visor', () => {
    const { e, key, tick } = setup(false);
    const head = e.char.bones[B.head]!;
    const rest = head.position.clone();
    expect(key.begin()).toBe(true);
    for (let i = 0; i < Math.floor(RIP * 60); i++) {
      tick(1);
      expect(head.position.distanceTo(rest)).toBeLessThan(1e-6);
    }
  });

  it.each(['deadWeight', 'backBreaker'])('%s kills at contact, explodes once and releases after the blast', kind => {
    const front = kind === 'backBreaker';
    const { e, ctx, key, kills, tick, frames, blasts, gore } = setup(front);
    expect(key.begin()).toBe(true);
    const head = e.char.bones[B.head]!;
    tick(60);
    const first = head.scale.y;
    tick(64);
    if (front) {
      expect(first).toBeLessThan(1);
      expect(head.scale.y).toBeLessThan(first);
    }
    tick(Math.ceil((front ? SNAP : RIP) * 60) - 1 - 124);
    expect(e.alive).toBe(true);
    expect(kills).toEqual([]);
    tick(3);
    expect(kills).toEqual([kind]);
    expect(gore.sever).toHaveBeenCalledTimes(front ? 0 : 1);
    expect(key.locked?.()).toBe(true);
    frames(0.98);
    expect(key.locked?.()).toBe(true);
    expect(blasts).toEqual([]);
    frames(1);
    expect(key.locked?.()).toBe(false);
    expect(ctx.player.parked).toBe(false);
    expect(blasts).toEqual(['juggernaut']);
    expect(ctx.time.scale).toBe(1);
    expect(kills).toEqual([kind]);
  });

  it.each(['deadWeight', 'backBreaker'])('%s keeps the player eye and first-person limbs through the blast', kind => {
    const front = kind === 'backBreaker';
    const { ctx, p, key, frames, blasts } = setup(front);
    const camera = new THREE.PerspectiveCamera(77);
    const viewScene = new THREE.Scene();
    const lights = { addFixture: vi.fn(() => 1), removeFixture: vi.fn(), flash: vi.fn() };
    const hand = () => ({ shown: false, pose: new Float32Array(20) });
    const L = hand(), R = hand();
    const spawn = vi.fn();
    const boot = vi.fn();
    Object.assign(ctx.render, { scene: new THREE.Scene(), camera, viewScene, lights });
    Object.assign(ctx.characters, { has: () => true, spawn });
    Object.assign(ctx.viewmodel.execHands!, { L, R, setHand: vi.fn(), solve: vi.fn() });
    Object.assign(ctx.viewmodel, {
      poseExecLeg: boot, toView: (at: THREE.Vector3, out: THREE.Vector3) => out.copy(at).applyMatrix4(camera.matrixWorldInverse),
    });
    const armsFov = ctx.render.viewCamera.fov;
    const last = p.eye.clone();
    let maxStep = 0, both = 0;
    expect(key.begin()).toBe(true);
    const draw = () => {
      camera.position.copy(p.eye);
      camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
      camera.fov = 77;
      camera.updateMatrixWorld(true);
      for (const settle of ctx.render.beforeDraw!) settle();
      expect(camera.position.distanceTo(p.eye)).toBeLessThan(1e-6);
      expect(camera.getWorldDirection(new THREE.Vector3()).dot(p.forward)).toBeGreaterThan(0.999);
      expect(viewScene.visible).toBe(true);
      maxStep = Math.max(maxStep, last.distanceTo(p.eye));
      last.copy(p.eye);
      if (L.shown && R.shown) {
        both++;
        expect(ctx.render.viewCamera.fov).toBe(camera.fov);
      }
    };
    frames(front ? 5.5 : 5.2, draw);
    expect(spawn).not.toHaveBeenCalled();
    expect(boot).toHaveBeenCalled();
    expect(both).toBeGreaterThan(150);
    expect(maxStep).toBeLessThan(0.17);
    expect(blasts).toEqual(['juggernaut']);
    expect(key.locked?.()).toBe(true);
    frames(0.75, draw);
    expect(key.locked?.()).toBe(false);
    expect(ctx.render.viewCamera.fov).toBe(armsFov);
    expect(camera.fov).toBe(77);
    expect(lights.removeFixture).toHaveBeenCalledTimes(lights.addFixture.mock.calls.length);
  });

  it('can interrupt a climb without a kill or leaving the head or input altered', () => {
    const { e, ctx, key, kills, tick } = setup(true);
    expect(key.begin()).toBe(true);
    tick(220);
    ctx.events.emit('execution:abort', { reason: 'cutscene' });
    expect(key.locked?.()).toBe(false);
    expect(e.char.bones[B.head]!.scale.y).toBe(1);
    expect(e.damageFilter).toBeNull();
    expect(e.scriptedNpc).toBe(false);
    expect(kills).toEqual([]);
  });
});
